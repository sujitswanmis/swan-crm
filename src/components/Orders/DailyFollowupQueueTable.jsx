'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Phone, MessageSquare, Plus, Search, Filter, CheckCircle2, Clock, AlertTriangle,
  RefreshCw, Building2, Package, Calendar, ArrowRight, Shield, Sparkles, User,
  History, ListOrdered, TrendingUp, Check, X, PhoneCall, PhoneOff, CalendarClock,
  FileSpreadsheet, Download, Trash2, IndianRupee
} from 'lucide-react';
import { useTableColumnResize, ColumnResizer } from '@/utils/tableColumnResize';
import DateRangePicker from '@/components/common/DateRangePicker';
import SearchableProductSelect from '@/components/common/SearchableProductSelect';
import {
  saveOrderFollowupAndRecur,
  getPartyCallHistory,
  getDailyCallLogLedger
} from '@/app/actions/orderFulfillment';
import { getTenantProducts } from '@/app/actions/tenantProducts';
import { formatISTDateTime, formatISTShortDate } from '@/utils/orderFrequency';
import { PRODUCT_GROUPS } from '@/config/productCatalog';
import { INDIAN_STATE_DISTRICTS } from '@/config/indianStateDistricts';
import MaskedPhoneDisplay from '../common/MaskedPhoneDisplay';
import StandardTablePagination from '../common/StandardTablePagination';
import { fetchPartyWorkspaceResource } from '@/utils/partyWorkspaceCache';
import { subscribeModuleDeepLink } from '@/utils/notificationDeepLink';
import { B2B_OPERATIONAL_STATUSES } from '@/components/Party/StageConfigModal';

const resolvePartnerOperationalStatus = (party) => {
  if (!party) return { id: 'Draft', label: '📝 Draft', color: '#94a3b8', bg: 'rgba(100, 116, 139, 0.15)', border: '#64748b', substage: '' };
  const rawStatus = party.activation_status || party.operational_status?.status || party.party_status || party.final_status || 'Draft';
  const substage = party.activation_substage || party.operational_status?.substage || '';

  const found = B2B_OPERATIONAL_STATUSES?.find(s => s.id === rawStatus);
  if (found) {
    return {
      id: found.id,
      label: found.label,
      color: found.color,
      bg: found.bg,
      border: found.border,
      substage
    };
  }

  if (rawStatus === 'Active') {
    return { id: 'Active', label: '🟢 Active', color: '#16a34a', bg: 'rgba(22, 163, 74, 0.15)', border: '#16a34a', substage };
  }
  if (rawStatus === 'Draft' || rawStatus === 'Draft_From_Lead') {
    return { id: 'Draft', label: '📝 Draft', color: '#94a3b8', bg: 'rgba(100, 116, 139, 0.15)', border: '#64748b', substage };
  }
  return {
    id: rawStatus,
    label: rawStatus,
    color: '#d97706',
    bg: 'rgba(217, 119, 6, 0.15)',
    border: '#d97706',
    substage
  };
};

const formatRescheduledDisplay = (val) => {
  if (!val) return '—';
  if (val.includes('(')) return val;
  try {
    const d = new Date(val);
    if (isNaN(d.getTime())) return val;
    return d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
  } catch (_) {
    return val;
  }
};

export default function DailyFollowupQueueTable({
  queue = [],
  loading = false,
  onRefresh,
  tenantId,
  userCompany,
  userName = 'Admin',
  userId = null,
  cacheScope = null
}) {
  // Top View Toggle: 'QUEUE' | 'LEDGER'
  const [viewMode, setViewMode] = useState('QUEUE');

  // Filters for Queue
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('DUE_TODAY');
  const [tierFilter, setTierFilter] = useState('ALL');
  const [stateFilter, setStateFilter] = useState('ALL');
  const [districtFilter, setDistrictFilter] = useState('ALL');
  const [billingTypeFilter, setBillingTypeFilter] = useState('ALL');

  // Ledger State
  const [todayLedger, setTodayLedger] = useState([]);
  const [loadingLedger, setLoadingLedger] = useState(false);
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerOutcomeFilter, setLedgerOutcomeFilter] = useState('ALL');
  const [ledgerLoaded, setLedgerLoaded] = useState(false);
  const ledgerRequestRef = useRef(0);
  const productRequestRef = useRef(0);
  const pendingPartyOpenRef = useRef(null);

  // Strict IST Date Helper for Ledger
  const todayISTStr = useMemo(() => {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  }, []);

  // Ledger Quick Date Presets State (Strict IST)
  const [ledgerDatePreset, setLedgerDatePreset] = useState('today');
  const [ledgerStartDate, setLedgerStartDate] = useState(todayISTStr);
  const [ledgerEndDate, setLedgerEndDate] = useState(todayISTStr);
  const [exportingExcel, setExportingExcel] = useState(false);

  // Pagination States
  const [queuePage, setQueuePage] = useState(1);
  const [queuePageSize, setQueuePageSize] = useState(25);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerPageSize, setLedgerPageSize] = useState(25);

  // Party History Drawer State
  const [historyParty, setHistoryParty] = useState(null);
  const [historyLogs, setHistoryLogs] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Dynamic Products Synced from Settings (tenant_products)
  const [availableProducts, setAvailableProducts] = useState([]);
  const [loadingProducts, setLoadingProducts] = useState(false);

  // Read current product pricing only when Order Punch is opened (strictly tenant & branch wise)
  const loadSettingsProducts = useCallback(async (partyBranch = null, partyTenant = null) => {
    const effectiveTenant = partyTenant || tenantId || userCompany || 'New Swan Group';
    const effectiveBranch = (partyBranch && partyBranch !== 'ALL') ? partyBranch : 'ALL';

    const res = await fetchPartyWorkspaceResource(cacheScope, `products_${effectiveTenant}_${effectiveBranch}`, () =>
      getTenantProducts(effectiveTenant, effectiveBranch));

    const rawList = Array.isArray(res) ? res : (Array.isArray(res?.products) ? res.products : []);
    const activeProducts = rawList.filter(p => p.is_active !== false);

    if (activeProducts.length > 0) {
      return activeProducts;
    }

    // Defensive fallback: if branch-specific query returned 0, fetch ALL for that tenant
    if (effectiveBranch !== 'ALL') {
      const allRes = await fetchPartyWorkspaceResource(cacheScope, `products_${effectiveTenant}_ALL`, () =>
        getTenantProducts(effectiveTenant, 'ALL'));
      const allList = Array.isArray(allRes) ? allRes : (Array.isArray(allRes?.products) ? allRes.products : []);
      const activeAll = allList.filter(p => p.is_active !== false);
      if (activeAll.length > 0) return activeAll;
    }

    return activeProducts;
  }, [cacheScope, userCompany, tenantId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setAvailableProducts([]);
      setTodayLedger([]);
      setLedgerLoaded(false);
      setLoadingProducts(false);
      setLoadingLedger(false);
    }, 0);
    return () => { clearTimeout(timer); ledgerRequestRef.current++; productRequestRef.current++; };
  }, [tenantId, userCompany, userId]);

  // Load Call Log Ledger with Date Preset & Range Support (Strict IST)
  const loadLedger = useCallback(async (opts = {}) => {
    const requestId = ++ledgerRequestRef.current;
    setLoadingLedger(true);
    const preset = opts.preset !== undefined ? opts.preset : ledgerDatePreset;
    const sDate = opts.startDate !== undefined ? opts.startDate : ledgerStartDate;
    const eDate = opts.endDate !== undefined ? opts.endDate : ledgerEndDate;
    try {
      const logs = await getDailyCallLogLedger(tenantId, {
        startDate: sDate,
        endDate: eDate,
        preset
      });
      if (ledgerRequestRef.current === requestId) {
        setTodayLedger(logs || []);
        setLedgerLoaded(true);
      }
    } catch (err) {
      console.warn('Error loading daily call log ledger:', err);
    } finally {
      if (ledgerRequestRef.current === requestId) setLoadingLedger(false);
    }
  }, [tenantId, ledgerDatePreset, ledgerStartDate, ledgerEndDate]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (viewMode === 'LEDGER') void loadLedger();
      else setLoadingLedger(false);
    }, 0);
    return () => { clearTimeout(timer); ledgerRequestRef.current++; };
  }, [loadLedger, viewMode]);

  const handleDateRangeChange = ({ preset, startDate, endDate }) => {
    setLedgerDatePreset(preset);
    setLedgerStartDate(startDate);
    setLedgerEndDate(endDate);
    setLedgerPage(1);
  };

  // Open History Drawer
  const openHistoryDrawer = async (partyItem) => {
    setHistoryParty(partyItem);
    setLoadingHistory(true);
    try {
      const logs = await getPartyCallHistory(partyItem.party_id, tenantId);
      setHistoryLogs(logs || []);
    } catch (err) {
      console.error('Error fetching party history:', err);
      setHistoryLogs([]);
    } finally {
      setLoadingHistory(false);
    }
  };

  // Call / Order Modal State
  const [selectedParty, setSelectedParty] = useState(null);
  const [callOutcome, setCallOutcome] = useState('ORDER_PLACED');
  const [orderItems, setOrderItems] = useState([
    { product: PRODUCT_GROUPS[0]?.name || 'Swan Rotary Tiller (Rotavator)', qty: 1, rate: 0 }
  ]);
  const [billingRoute, setBillingRoute] = useState('DIRECT_COMPANY_BILLING');
  const [preferredDispatchDate, setPreferredDispatchDate] = useState('');
  
  // Outcome specific fields
  const [noOrderReason, setNoOrderReason] = useState('STOCK_FULL');
  const [nextRequirementDate, setNextRequirementDate] = useState('');
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleTimeSlot, setRescheduleTimeSlot] = useState('11:00 AM - 01:00 PM');
  const [unreachableSubReason, setUnreachableSubReason] = useState('RINGING_NO_ANSWER');
  const [unreachableRetryOption, setUnreachableRetryOption] = useState('RETRY_2_HOURS');
  const [callNotes, setCallNotes] = useState('');
  
  const [saving, setSaving] = useState(false);
  const [feedbackSuccess, setFeedbackSuccess] = useState('');

  // Table Column Resizer - Queue Table
  const defaultCols = {
    code_tier: 160,
    firm_contact: 240,
    location: 150,
    frequency: 150,
    due_status: 150,
    last_interaction: 240,
    actions: 170
  };
  const { columnWidths, startResize, resetWidths } = useTableColumnResize('daily_queue_table_widths_v2', defaultCols);

  // Table Column Resizer - Ledger Table
  const defaultLedgerCols = {
    call_time: 180,
    partner: 250,
    caller: 160,
    outcome: 180,
    details: 240,
    notes: 260
  };
  const {
    columnWidths: ledgerWidths,
    startResize: startLedgerResize,
    resetWidths: resetLedgerWidths
  } = useTableColumnResize('daily_ledger_table_widths_v1', defaultLedgerCols);

  const openCallModal = async (partyItem, defaultOutcome = 'ORDER_PLACED') => {
    const requestId = ++productRequestRef.current;
    setLoadingProducts(true);
    const p = partyItem?.party;
    const partyBranch = p?.our_company || p?.branch_name || 'ALL';
    const partyTenant = p?.tenant_id || tenantId || userCompany;
    let products = [];
    try {
      products = await loadSettingsProducts(partyBranch, partyTenant);
      if (productRequestRef.current !== requestId) return;
      setAvailableProducts(products);
    } catch (err) {
      console.warn('Error loading settings products for daily queue:', err);
    } finally {
      if (productRequestRef.current === requestId) setLoadingProducts(false);
    }
    if (productRequestRef.current !== requestId) return;
    setSelectedParty(partyItem);
    setCallOutcome(defaultOutcome);
    setFeedbackSuccess('');
    // Pre-fill with first active configured product from Settings or clean row
    const firstProd = products && products.length > 0 ? products[0] : null;
    setOrderItems([
      {
        product: firstProd?.name || '',
        qty: 1,
        rate: (firstProd && firstProd.price != null && firstProd.price !== '') ? Number(firstProd.price) : 0
      }
    ]);
    setBillingRoute(partyItem.party?.billing_route_type || 'DIRECT_COMPANY_BILLING');
    setPreferredDispatchDate('');
    setNoOrderReason('STOCK_FULL');
    setNextRequirementDate('');
    setRescheduleDate('');
    setRescheduleTimeSlot('11:00 AM - 01:00 PM');
    setUnreachableSubReason('RINGING_NO_ANSWER');
    setUnreachableRetryOption('RETRY_2_HOURS');
    setCallNotes('');
  };

  useEffect(() => {
    return subscribeModuleDeepLink('order_followup', (payload) => {
      if (!payload) return;
      setViewMode('QUEUE');
      if (payload.q !== undefined) {
        setSearchTerm(String(payload.q || ''));
      }
      const f = String(payload.filter || '').toLowerCase();
      if (f === 'overdue') {
        setStatusFilter('OVERDUE');
      } else if (f === 'due' || f === 'due_today' || f === 'callback') {
        setStatusFilter('DUE_TODAY');
      } else if (payload.partyId || payload.q) {
        setStatusFilter('ALL');
      }
      if (payload.partyId || payload.q) {
        pendingPartyOpenRef.current = {
          partyId: payload.partyId ? String(payload.partyId) : '',
          q: String(payload.q || '').trim().toLowerCase()
        };
      }
    });
  }, []);

  useEffect(() => {
    const dl = pendingPartyOpenRef.current;
    if (!dl || !Array.isArray(queue) || queue.length === 0) return;
    const matched = queue.find((item) => {
      const p = item?.party;
      const pid = String(item?.party_id || p?.id || '');
      if (dl.partyId && pid === dl.partyId) return true;
      if (!dl.q || !p) return false;
      const code = String(p.distributor_code || p.dealer_code || p.party_universal_code || '').toLowerCase();
      const firm = String(p.firm_name || '').toLowerCase();
      return (code && code === dl.q) || (firm && firm.includes(dl.q));
    });
    if (matched) {
      pendingPartyOpenRef.current = null;
      void openCallModal(matched);
    }
  }, [queue]);

  const qtyInputRefs = useRef([]);

  const focusQtyInput = useCallback((index) => {
    if (qtyInputRefs.current[index]) {
      qtyInputRefs.current[index].focus();
      if (typeof qtyInputRefs.current[index].select === 'function') {
        qtyInputRefs.current[index].select();
      }
    }
  }, []);

  const handleAddItem = () => {
    // Add clean blank row so executive can search and select product without confusion
    const newItems = [...orderItems, { product: '', qty: 1, rate: 0 }];
    setOrderItems(newItems);
  };

  const handleRemoveItem = (index) => {
    if (orderItems.length <= 1) return;
    setOrderItems(orderItems.filter((_, i) => i !== index));
  };

  const handleProductSelect = useCallback((index, selectedProduct) => {
    const updated = [...orderItems];
    if (typeof selectedProduct === 'string') {
      updated[index].product = selectedProduct;
      const matched = availableProducts.find(p => p.name === selectedProduct);
      if (matched && matched.price != null && matched.price !== '') {
        updated[index].rate = Number(matched.price) || 0;
      }
    } else if (selectedProduct && typeof selectedProduct === 'object') {
      updated[index].product = selectedProduct.name;
      if (selectedProduct.price != null && selectedProduct.price !== '') {
        updated[index].rate = Number(selectedProduct.price) || 0;
      }
    }
    setOrderItems(updated);
  }, [orderItems, availableProducts]);

  const handleItemChange = (index, field, value) => {
    const updated = [...orderItems];
    updated[index][field] = value;
    if (field === 'product') {
      const matched = availableProducts.find(p => p.name === value);
      if (matched && matched.price !== undefined && matched.price !== null) {
        updated[index].rate = Number(matched.price) || 0;
      }
    }
    setOrderItems(updated);
  };

  const orderTotalQuantity = useMemo(() => {
    return orderItems.reduce((acc, it) => acc + (Number(it.qty) || 0), 0);
  }, [orderItems]);

  const orderTotalAmount = useMemo(() => {
    return orderItems.reduce((acc, it) => acc + ((Number(it.qty) || 0) * (Number(it.rate) || 0)), 0);
  }, [orderItems]);

  const handleSubmitCall = async (e) => {
    e.preventDefault();
    if (!selectedParty) return;
    setSaving(true);
    try {
      const isOrder = callOutcome === 'ORDER_PLACED';
      let validOrderItems = orderItems;
      if (isOrder) {
        validOrderItems = orderItems.filter(it => it.product && it.product.trim() !== '');
        if (validOrderItems.length === 0) {
          alert('Please search and select at least one product before punching the order.');
          setSaving(false);
          return;
        }
      }
      const totalQty = validOrderItems.reduce((acc, it) => acc + (Number(it.qty) || 0), 0);
      const totalAmount = validOrderItems.reduce((acc, it) => acc + ((Number(it.qty) || 0) * (Number(it.rate) || 0)), 0);

      // Determine notes and reason based on disposition
      let resolvedReason = '';
      if (callOutcome === 'NO_ORDER') {
        resolvedReason = noOrderReason + (nextRequirementDate ? ` (Req by: ${nextRequirementDate})` : '');
      } else if (callOutcome === 'UNREACHABLE') {
        resolvedReason = unreachableSubReason + ` [Action: ${unreachableRetryOption}]`;
      }

      let resolvedRescheduledTime = null;
      let finalFollowupNotes = callNotes || '';
      if (callOutcome === 'RESCHEDULED' && rescheduleDate) {
        let slotHour = 11;
        let slotMin = 0;
        const match = (rescheduleTimeSlot || '').match(/^(\d{1,2}):(\d{2})\s*(AM|PM)/i);
        if (match) {
          let h = parseInt(match[1], 10);
          const m = parseInt(match[2], 10);
          const ampm = match[3].toUpperCase();
          if (ampm === 'PM' && h < 12) h += 12;
          if (ampm === 'AM' && h === 12) h = 0;
          slotHour = h;
          slotMin = m;
        }
        const pad = (n) => String(n).padStart(2, '0');
        resolvedRescheduledTime = `${rescheduleDate}T${pad(slotHour)}:${pad(slotMin)}:00+05:30`;
        finalFollowupNotes = (finalFollowupNotes ? `${finalFollowupNotes} | ` : '') + `[Rescheduled Slot: ${rescheduleTimeSlot}]`;
      }

      const res = await saveOrderFollowupAndRecur({
        party_id: selectedParty.party_id,
        call_status: callOutcome,
        assigned_caller_name: userName || 'Admin',
        assigned_caller_id: userId || null,
        product: validOrderItems[0]?.product || '',
        qty: totalQty,
        total_amount: totalAmount,
        order_line_items: validOrderItems,
        billing_route: billingRoute,
        preferred_dispatch_date: preferredDispatchDate || null,
        next_followup_date: (callOutcome === 'RESCHEDULED' && rescheduleDate) ? rescheduleDate : null,
        no_order_reason: resolvedReason,
        rescheduled_time: resolvedRescheduledTime,
        notes: finalFollowupNotes
      }, tenantId);

      if (res.success) {
        setFeedbackSuccess(
          isOrder
            ? `✓ Order punched successfully! Generated Order #${res.generated_order_no}. Next frequency cycle auto-scheduled.`
            : `✓ Call recorded! Next follow-up auto-scheduled.`
        );
        if (onRefresh) onRefresh();
        setLedgerLoaded(false);
        if (viewMode === 'LEDGER') void loadLedger();
        setTimeout(() => {
          setSelectedParty(null);
          setFeedbackSuccess('');
        }, 1200);
      } else {
        alert('Failed to save follow-up: ' + (res.error || 'Unknown error'));
      }
    } catch (err) {
      alert('Error recording call: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  // Available States from Queue
  const availableStates = useMemo(() => {
    const set = new Set();
    queue.forEach(item => {
      const st = (item.party?.state_name || '').trim();
      if (st) set.add(st);
    });
    return Array.from(set).sort();
  }, [queue]);

  // Dependent Available Districts based on stateFilter
  const availableDistricts = useMemo(() => {
    if (stateFilter !== 'ALL') {
      const set = new Set();
      const mapped = INDIAN_STATE_DISTRICTS[stateFilter] || [];
      mapped.forEach(d => { if (d) set.add(d.trim()); });
      queue.forEach(item => {
        const p = item.party;
        if ((p?.state_name || '').toLowerCase() === stateFilter.toLowerCase()) {
          const d = (p?.district_name || '').trim();
          if (d) set.add(d);
        }
      });
      return Array.from(set).sort();
    }
    const set = new Set();
    queue.forEach(item => {
      const d = (item.party?.district_name || '').trim();
      if (d) set.add(d);
    });
    return Array.from(set).sort();
  }, [queue, stateFilter]);

  const handleStateChange = (newState) => {
    setStateFilter(newState);
    setDistrictFilter('ALL');
  };

  const isAnyFilterActive = Boolean(
    searchTerm || statusFilter !== 'DUE_TODAY' || tierFilter !== 'ALL' ||
    stateFilter !== 'ALL' || districtFilter !== 'ALL' || billingTypeFilter !== 'ALL'
  );

  const handleResetFilters = () => {
    setSearchTerm('');
    setStatusFilter('DUE_TODAY');
    setTierFilter('ALL');
    setStateFilter('ALL');
    setDistrictFilter('ALL');
    setBillingTypeFilter('ALL');
  };

  // Filtered queue
  const todayStr = useMemo(() => {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  }, []);

  const filteredQueue = useMemo(() => {
    return queue.filter(item => {
      const p = item.party;
      if (!p) return false;

      // Exclude unconfirmed S00 handoffs / drafts (strictly match Party Master Report)
      const isUnconfirmedHandoff = p.party_status === 'Draft_From_Lead' || p.onboarding_stage === 'S00_Party_Entry';
      if (isUnconfirmedHandoff) return false;

      // 1. Tier Filter
      if (tierFilter !== 'ALL' && (p.party_type || '').toLowerCase() !== tierFilter.toLowerCase()) return false;

      // 2. Status Filter
      if (statusFilter === 'DUE_TODAY' && item.next_due_date !== todayStr) return false;
      if (statusFilter === 'OVERDUE' && item.next_due_date >= todayStr) return false;
      if (statusFilter === 'COMPLETED_TODAY' && !item.isCompletedToday) return false;

      // 3. State Filter
      if (stateFilter !== 'ALL' && (p.state_name || '').toLowerCase() !== stateFilter.toLowerCase()) return false;

      // 4. District Filter
      if (districtFilter !== 'ALL' && (p.district_name || '').toLowerCase() !== districtFilter.toLowerCase()) return false;

      // 5. Billing Type Filter
      if (billingTypeFilter !== 'ALL') {
        const partyBilling = p.billing_route_type || 'DIRECT_COMPANY_BILLING';
        if (partyBilling !== billingTypeFilter) return false;
      }

      // 6. Deep Multi-Field Search (Code, Firm, Phones, District, State, City, Contact Person, GSTIN, Address)
      if (searchTerm) {
        const term = searchTerm.toLowerCase().trim();
        const cleanTermDigits = term.replace(/\D/g, '');
        const cleanTermAlphanum = term.replace(/[^a-z0-9]/gi, '');

        const code = (p.distributor_code || p.dealer_code || p.party_universal_code || '').toLowerCase();
        const cleanCode = code.replace(/[^a-z0-9]/gi, '');

        const firm = (p.firm_name || '').toLowerCase();
        const legal = (p.legal_name || '').toLowerCase();
        const trade = (p.trade_name || '').toLowerCase();

        const person = (p.owner_name || p.contact_person_name_1 || '').toLowerCase();
        const dist = (p.district_name || '').toLowerCase();
        const state = (p.state_name || '').toLowerCase();
        const city = (p.city_village || p.city || '').toLowerCase();
        const address = (p.address || '').toLowerCase();
        const gstin = (p.gstin || '').toLowerCase();

        // Phone numbers (primary, contact person, business, etc.)
        const phones = [
          p.contact_mobile_1_1,
          p.contact_mobile_1_2,
          p.primary_mobile,
          p.biz_contact_no_1,
          p.phone
        ].filter(Boolean).map(String);

        const phoneMatches = (cleanTermDigits.length >= 3 && phones.some(ph => ph.replace(/\D/g, '').includes(cleanTermDigits))) ||
                             phones.some(ph => ph.toLowerCase().includes(term));

        const codeMatches = code.includes(term) || (cleanTermAlphanum && cleanCode.includes(cleanTermAlphanum));
        const textMatches = firm.includes(term) || legal.includes(term) || trade.includes(term) ||
                            person.includes(term) || dist.includes(term) || state.includes(term) ||
                            city.includes(term) || address.includes(term) || gstin.includes(term);

        if (!codeMatches && !textMatches && !phoneMatches) return false;
      }

      return true;
    });
  }, [queue, statusFilter, tierFilter, stateFilter, districtFilter, billingTypeFilter, searchTerm, todayStr]);

  // Queue KPI counts
  const kpis = useMemo(() => {
    const total = queue.length;
    const dueToday = queue.filter(q => q.next_due_date === todayStr).length;
    const overdue = queue.filter(q => q.next_due_date < todayStr).length;
    const completedToday = queue.filter(q => q.isCompletedToday).length;
    return { total, dueToday, overdue, completedToday };
  }, [queue, todayStr]);

  // Ledger KPI counts
  const ledgerMetrics = useMemo(() => {
    const totalCalls = todayLedger.length;
    const ordersPlaced = todayLedger.filter(l => l.call_status === 'ORDER_PLACED');
    const orderCount = ordersPlaced.length;
    const totalValue = ordersPlaced.reduce((acc, l) => {
      const items = Array.isArray(l.order_line_items) ? l.order_line_items : [];
      const sum = items.reduce((s, it) => s + ((Number(it.qty) || 0) * (Number(it.rate) || 0)), 0);
      return acc + sum;
    }, 0);
    const noOrders = todayLedger.filter(l => l.call_status === 'NO_ORDER').length;
    const callbacks = todayLedger.filter(l => l.call_status === 'RESCHEDULED').length;
    const unreachable = todayLedger.filter(l => l.call_status === 'UNREACHABLE').length;
    const conversionRate = totalCalls > 0 ? Math.round((orderCount / totalCalls) * 100) : 0;

    return { totalCalls, orderCount, totalValue, noOrders, callbacks, unreachable, conversionRate };
  }, [todayLedger]);

  // Filtered Ledger list
  const filteredLedger = useMemo(() => {
    return todayLedger.filter(log => {
      if (ledgerOutcomeFilter !== 'ALL' && log.call_status !== ledgerOutcomeFilter) return false;
      if (!ledgerSearch) return true;
      const term = ledgerSearch.toLowerCase().trim();
      const firm = (log.party?.firm_name || '').toLowerCase();
      const caller = (log.assigned_caller_name || '').toLowerCase();
      const orderNo = (log.generated_order_no || '').toLowerCase();
      return firm.includes(term) || caller.includes(term) || orderNo.includes(term);
    });
  }, [todayLedger, ledgerSearch, ledgerOutcomeFilter]);

  // Auto-reset queue page on filter changes
  useEffect(() => {
    setQueuePage(1);
  }, [searchTerm, statusFilter, tierFilter, stateFilter, districtFilter, billingTypeFilter, queuePageSize]);

  // Auto-reset ledger page on filter or date changes
  useEffect(() => {
    setLedgerPage(1);
  }, [ledgerSearch, ledgerOutcomeFilter, ledgerPageSize, ledgerDatePreset, ledgerStartDate, ledgerEndDate]);

  const paginatedQueue = useMemo(() => {
    if (queuePageSize === 100000) return filteredQueue;
    const start = (queuePage - 1) * queuePageSize;
    return filteredQueue.slice(start, start + queuePageSize);
  }, [filteredQueue, queuePage, queuePageSize]);

  const paginatedLedger = useMemo(() => {
    if (ledgerPageSize === 100000) return filteredLedger;
    const start = (ledgerPage - 1) * ledgerPageSize;
    return filteredLedger.slice(start, start + ledgerPageSize);
  }, [filteredLedger, ledgerPage, ledgerPageSize]);

  // Export Call Log Ledger to Excel
  const exportLedgerToExcel = async () => {
    if (filteredLedger.length === 0) {
      alert('No call records available to export for the selected filter.');
      return;
    }
    setExportingExcel(true);
    try {
      const ExcelJS = (await import('exceljs')).default;
      const { saveAs } = await import('file-saver');

      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Call Log Ledger');

      worksheet.columns = [
        { header: 'Call Time (IST)', key: 'call_time', width: 22 },
        { header: 'Party ID', key: 'party_id', width: 22 },
        { header: 'Channel Partner', key: 'firm_name', width: 28 },
        { header: 'Owner Name', key: 'owner_name', width: 20 },
        { header: 'Contact Mobile', key: 'mobile', width: 16 },
        { header: 'District', key: 'district', width: 18 },
        { header: 'State', key: 'state', width: 18 },
        { header: 'Calling Employee', key: 'caller', width: 20 },
        { header: 'Call Outcome', key: 'outcome', width: 24 },
        { header: 'Order #', key: 'order_no', width: 16 },
        { header: 'Punched Products', key: 'products', width: 36 },
        { header: 'Order Value (₹)', key: 'order_value', width: 18 },
        { header: 'Billing Route', key: 'billing_route', width: 24 },
        { header: 'Preferred Dispatch Date', key: 'dispatch_date', width: 22 },
        { header: 'No Order Reason', key: 'no_order_reason', width: 25 },
        { header: 'Callback Scheduled', key: 'rescheduled_time', width: 22 },
        { header: 'Conversation Notes', key: 'notes', width: 40 }
      ];

      filteredLedger.forEach(log => {
        const p = log.party || {};
        const items = Array.isArray(log.order_line_items) ? log.order_line_items : [];
        const prodSummary = items.map(it => `${it.product || ''} (Qty: ${it.qty || 0}, Rate: ₹${it.rate || 0})`).join('; ');
        const totalVal = items.reduce((sum, it) => sum + ((Number(it.qty) || 0) * (Number(it.rate) || 0)), 0);

        let outcomeLabel = log.call_status;
        if (log.call_status === 'ORDER_PLACED') outcomeLabel = 'Order Placed';
        else if (log.call_status === 'NO_ORDER') outcomeLabel = 'Stock Full / No Order';
        else if (log.call_status === 'RESCHEDULED') outcomeLabel = 'Callback Later';
        else if (log.call_status === 'UNREACHABLE') outcomeLabel = 'Ringing / Unreachable';

        // Party ID / Code Resolution
        const partyIdDisplay = p.party_universal_code || p.distributor_code || p.dealer_code || p.external_sap_code || p.id || log.party_id || '—';

        // Strict Masking for Mobile Number (e.g. xxxxxx4022)
        const rawPhone = p.primary_mobile || p.contact_mobile_1_1 || '';
        const cleanDigits = String(rawPhone).replace(/\D/g, '');
        const maskedPhone = cleanDigits.length >= 4 
          ? `xxxxxx${cleanDigits.slice(-4)}` 
          : (rawPhone || '—');

        worksheet.addRow({
          call_time: formatISTDateTime(log.created_at),
          party_id: partyIdDisplay,
          firm_name: p.firm_name || '—',
          owner_name: p.owner_name || '—',
          mobile: maskedPhone,
          district: p.district_name || '—',
          state: p.state_name || '—',
          caller: log.assigned_caller_name || 'Admin',
          outcome: outcomeLabel,
          order_no: log.generated_order_no || '—',
          products: prodSummary || '—',
          order_value: log.is_order_placed ? totalVal : '—',
          billing_route: log.billing_route || '—',
          dispatch_date: log.preferred_dispatch_date || '—',
          no_order_reason: log.no_order_reason || '—',
          rescheduled_time: formatRescheduledDisplay(log.rescheduled_time) || '—',
          notes: log.notes || '—'
        });
      });

      // Style Header Row
      const headerRow = worksheet.getRow(1);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF059669' }
      };
      headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
      headerRow.height = 26;

      const buffer = await workbook.xlsx.writeBuffer();
      const dateLabel = ledgerDatePreset === 'today' ? 'Today' : (ledgerStartDate ? `${ledgerStartDate}_to_${ledgerEndDate}` : 'All_Time');
      saveAs(new Blob([buffer]), `Order_Desk_Call_Log_${dateLabel}.xlsx`);
    } catch (err) {
      console.error('Export Excel failed:', err);
      alert('Failed to export Excel: ' + (err.message || 'Unknown error'));
    } finally {
      setExportingExcel(false);
    }
  };

  return (
    <div style={{ width: '100%' }}>
      {/* Top View Toggle: Calling Queue vs Today's Call Log Ledger */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '0.75rem',
        marginBottom: '1rem'
      }}>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.35rem',
          background: 'var(--bg-surface)',
          padding: '0.25rem',
          borderRadius: '10px',
          border: '1px solid var(--border-light)'
        }}>
          <button
            type="button"
            onClick={() => setViewMode('QUEUE')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.45rem',
              padding: '0.5rem 1rem',
              borderRadius: '8px',
              border: 'none',
              background: viewMode === 'QUEUE' ? 'var(--channel-action-fill)' : 'transparent',
              color: viewMode === 'QUEUE' ? '#fff' : 'var(--text-secondary)',
              fontWeight: viewMode === 'QUEUE' ? 700 : 600,
              fontSize: '0.84rem',
              cursor: 'pointer',
              transition: 'all 0.15s ease'
            }}
          >
            <Phone size={14} />
            <span>Order Desk Calling ({filteredQueue.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setViewMode('LEDGER')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.45rem',
              padding: '0.5rem 1rem',
              borderRadius: '8px',
              border: 'none',
              background: viewMode === 'LEDGER' ? 'var(--spc-view-success-fill)' : 'transparent',
              color: viewMode === 'LEDGER' ? '#fff' : 'var(--text-secondary)',
              fontWeight: viewMode === 'LEDGER' ? 700 : 600,
              fontSize: '0.84rem',
              cursor: 'pointer',
              transition: 'all 0.15s ease'
            }}
          >
            <History size={14} />
            <span>{ledgerDatePreset === 'today' ? "Today's Call Log Ledger" : "Call Log Ledger"}{ledgerLoaded ? ` (${todayLedger.length})` : ''}</span>
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <div style={{
            fontSize: '0.78rem',
            color: 'var(--text-secondary)',
            display: 'flex',
            alignItems: 'center',
            gap: '0.35rem',
            background: 'var(--bg-surface)',
            padding: '0.45rem 0.85rem',
            borderRadius: '8px',
            border: '1px solid var(--border-light)'
          }}>
            <User size={13} style={{ color: 'var(--spc-view-info)' }} />
            <span>Logged in as: <strong style={{ color: 'var(--text-primary)' }}>{userName || 'Admin'}</strong></span>
          </div>

          <button
            type="button"
            onClick={() => { if (onRefresh) onRefresh(); if (viewMode === 'LEDGER') void loadLedger(); }}
            disabled={loading || loadingLedger}
            style={{
              padding: '0.45rem 0.85rem',
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-light)',
              borderRadius: '8px',
              color: 'var(--text-primary)',
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              cursor: (loading || loadingLedger) ? 'not-allowed' : 'pointer',
              fontSize: '0.82rem',
              fontWeight: 600
            }}
          >
            <RefreshCw size={13} className={(loading || loadingLedger) ? 'animate-spin' : ''} />
            Refresh Data
          </button>
        </div>
      </div>

      {/* VIEW MODE 1: CALLING QUEUE */}
      {viewMode === 'QUEUE' && (
        <>
          {/* KPI Ribbon for Queue */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: '0.75rem',
            marginBottom: '1rem'
          }}>
            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '10px', padding: '0.85rem 1rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div style={{ width: '40px', height: '40px', borderRadius: '8px', background: 'var(--spc-view-info-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--spc-view-info)' }}>
                <Phone size={20} />
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>Due Today (IST)</div>
                <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)' }}>{kpis.dueToday}</div>
              </div>
            </div>

            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '10px', padding: '0.85rem 1rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div style={{ width: '40px', height: '40px', borderRadius: '8px', background: 'var(--spc-view-danger-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--spc-view-danger)' }}>
                <Clock size={20} />
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--spc-view-danger)', fontWeight: 600, textTransform: 'uppercase' }}>Overdue Calls</div>
                <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--spc-view-danger)' }}>{kpis.overdue}</div>
              </div>
            </div>

            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '10px', padding: '0.85rem 1rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div style={{ width: '40px', height: '40px', borderRadius: '8px', background: 'var(--spc-view-success-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--spc-view-success)' }}>
                <CheckCircle2 size={20} />
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--spc-view-success)', fontWeight: 600, textTransform: 'uppercase' }}>Completed Today</div>
                <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--spc-view-success)' }}>{kpis.completedToday}</div>
              </div>
            </div>

            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '10px', padding: '0.85rem 1rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div style={{ width: '40px', height: '40px', borderRadius: '8px', background: 'var(--spc-view-violet-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--spc-view-violet)' }}>
                <Building2 size={20} />
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--spc-view-violet)', fontWeight: 600, textTransform: 'uppercase' }}>Total Network</div>
                <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)' }}>{kpis.total}</div>
              </div>
            </div>
          </div>

          {/* Filter and Search Bar */}
          <div style={{
            background: 'var(--bg-surface)',
            padding: '0.85rem 1rem',
            borderRadius: '10px',
            marginBottom: '1rem',
            border: '1px solid var(--border-light)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flex: '1 1 280px', maxWidth: '380px' }}>
              <div style={{ position: 'relative', width: '100%' }}>
                <Search size={15} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--text-secondary)' }} />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  placeholder="Search by Code, Firm, Phone, District, State..."
                  style={{
                    width: '100%',
                    padding: '0.5rem 1.8rem 0.5rem 2.2rem',
                    background: 'var(--bg-primary)',
                    border: '1px solid var(--border-light)',
                    borderRadius: '8px',
                    color: 'var(--text-primary)',
                    fontSize: '0.84rem'
                  }}
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    style={{
                      position: 'absolute',
                      right: '8px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      color: 'var(--text-secondary)',
                      cursor: 'pointer',
                      padding: '2px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                    title="Clear search"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              {/* Status Filter */}
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                style={{
                  padding: '0.5rem 0.75rem',
                  background: 'var(--bg-primary)',
                  border: '1px solid var(--border-light)',
                  borderRadius: '8px',
                  color: 'var(--text-primary)',
                  fontSize: '0.82rem'
                }}
              >
                <option value="DUE_TODAY">📞 Due Today ({kpis.dueToday})</option>
                <option value="OVERDUE">⚠️ Overdue Calls ({kpis.overdue})</option>
                <option value="COMPLETED_TODAY">✓ Completed Today ({kpis.completedToday})</option>
                <option value="ALL">All Network Partners ({kpis.total})</option>
              </select>

              {/* Partner Tier */}
              <select
                value={tierFilter}
                onChange={e => setTierFilter(e.target.value)}
                style={{
                  padding: '0.5rem 0.75rem',
                  background: 'var(--bg-primary)',
                  border: '1px solid var(--border-light)',
                  borderRadius: '8px',
                  color: 'var(--text-primary)',
                  fontSize: '0.82rem'
                }}
              >
                <option value="ALL">All Partner Tiers</option>
                <option value="Distributor">👑 Distributor</option>
                <option value="Dealer">🏬 Dealer</option>
                <option value="Sub-Dealer">🤝 Sub-Dealer</option>
              </select>

              {/* State Filter */}
              <select
                value={stateFilter}
                onChange={e => handleStateChange(e.target.value)}
                style={{
                  padding: '0.5rem 0.75rem',
                  background: stateFilter !== 'ALL' ? 'var(--spc-view-info-bg)' : 'var(--bg-primary)',
                  border: stateFilter !== 'ALL' ? '1px solid var(--accent-color, #2563eb)' : '1px solid var(--border-light)',
                  borderRadius: '8px',
                  color: 'var(--text-primary)',
                  fontSize: '0.82rem',
                  fontWeight: stateFilter !== 'ALL' ? 600 : 400
                }}
              >
                <option value="ALL">📍 All States ({availableStates.length})</option>
                {availableStates.map(st => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>

              {/* District Filter (Dependent on State) */}
              <select
                value={districtFilter}
                onChange={e => setDistrictFilter(e.target.value)}
                style={{
                  padding: '0.5rem 0.75rem',
                  background: districtFilter !== 'ALL' ? 'var(--spc-view-info-bg)' : 'var(--bg-primary)',
                  border: districtFilter !== 'ALL' ? '1px solid var(--accent-color, #2563eb)' : '1px solid var(--border-light)',
                  borderRadius: '8px',
                  color: 'var(--text-primary)',
                  fontSize: '0.82rem',
                  fontWeight: districtFilter !== 'ALL' ? 600 : 400
                }}
              >
                <option value="ALL">
                  🏙️ {stateFilter === 'ALL' ? `All Districts (${availableDistricts.length})` : `All in ${stateFilter} (${availableDistricts.length})`}
                </option>
                {availableDistricts.map(dt => (
                  <option key={dt} value={dt}>{dt}</option>
                ))}
              </select>

              {/* Billing Type Filter */}
              <select
                value={billingTypeFilter}
                onChange={e => setBillingTypeFilter(e.target.value)}
                style={{
                  padding: '0.5rem 0.75rem',
                  background: billingTypeFilter !== 'ALL' ? 'var(--spc-view-info-bg)' : 'var(--bg-primary)',
                  border: billingTypeFilter !== 'ALL' ? '1px solid var(--accent-color, #2563eb)' : '1px solid var(--border-light)',
                  borderRadius: '8px',
                  color: 'var(--text-primary)',
                  fontSize: '0.82rem',
                  fontWeight: billingTypeFilter !== 'ALL' ? 600 : 400
                }}
              >
                <option value="ALL">💳 All Billing Types</option>
                <option value="DIRECT_COMPANY_BILLING">Direct Company Billing</option>
                <option value="DEALER_BILLED">Dealer Billed</option>
                <option value="DISTRIBUTOR_BILLED">Distributor Billed</option>
              </select>

              {/* Reset Filters Button */}
              {isAnyFilterActive && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: '0.5rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-secondary)',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                  title="Reset all filters to default"
                >
                  <RefreshCw size={12} /> Reset
                </button>
              )}
            </div>
          </div>

          {/* Table with Resizable Columns and Sticky Header */}
          <div style={{
            background: 'var(--bg-surface)',
            borderRadius: '12px',
            border: '1px solid var(--border-light)',
            overflow: 'hidden',
            width: '100%',
            display: 'flex',
            flexDirection: 'column'
          }}>
            <div style={{ overflow: 'auto', maxHeight: 'calc(100vh - 310px)', minHeight: '380px', width: '100%' }}>
              <table style={{ width: '100%', minWidth: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.84rem' }}>
                <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)' }}>
                  <tr style={{ background: 'var(--bg-surface)', borderBottom: '1px solid var(--border-light)', color: 'var(--text-secondary)' }}>
                    <th style={{ width: `${columnWidths.code_tier}px`, padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                      Code &amp; Tier
                      <ColumnResizer onMouseDown={e => startResize('code_tier', e)} onDoubleClick={() => resetWidths()} />
                    </th>
                    <th style={{ width: `${columnWidths.firm_contact}px`, padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                      Firm &amp; Contact
                      <ColumnResizer onMouseDown={e => startResize('firm_contact', e)} onDoubleClick={() => resetWidths()} />
                    </th>
                    <th style={{ width: `${columnWidths.location}px`, padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                      Location
                      <ColumnResizer onMouseDown={e => startResize('location', e)} onDoubleClick={() => resetWidths()} />
                    </th>
                    <th style={{ width: `${columnWidths.frequency}px`, padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                      Frequency
                      <ColumnResizer onMouseDown={e => startResize('frequency', e)} onDoubleClick={() => resetWidths()} />
                    </th>
                    <th style={{ width: `${columnWidths.due_status}px`, padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                      Schedule Due (IST)
                      <ColumnResizer onMouseDown={e => startResize('due_status', e)} onDoubleClick={() => resetWidths()} />
                    </th>
                    <th style={{ width: `${columnWidths.last_interaction}px`, padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                      Last Call &amp; Emp
                      <ColumnResizer onMouseDown={e => startResize('last_interaction', e)} onDoubleClick={() => resetWidths()} />
                    </th>
                    <th style={{ width: `${columnWidths.actions}px`, padding: '0.85rem 1rem', textAlign: 'center', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                      Actions
                      <ColumnResizer onMouseDown={e => startResize('actions', e)} onDoubleClick={() => resetWidths()} />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredQueue.length === 0 ? (
                    <tr>
                      <td colSpan="7" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                        <div style={{ fontSize: '0.92rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.4rem' }}>
                          No partners in queue matching the current filter.
                        </div>
                        {searchTerm && statusFilter !== 'ALL' && (
                          <div style={{ marginTop: '0.65rem' }}>
                            <button
                              type="button"
                              onClick={() => setStatusFilter('ALL')}
                              style={{
                                padding: '0.45rem 0.9rem',
                                background: 'var(--channel-action-fill)',
                                color: '#fff',
                                border: 'none',
                                borderRadius: '6px',
                                fontSize: '0.82rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.4rem'
                              }}
                            >
                              <Search size={13} /> Search "{searchTerm}" in All Network Partners ({kpis.total})
                            </button>
                          </div>
                        )}
                        {isAnyFilterActive && (
                          <div style={{ marginTop: '0.5rem' }}>
                            <button
                              type="button"
                              onClick={handleResetFilters}
                              style={{
                                padding: '0.35rem 0.75rem',
                                background: 'var(--bg-primary)',
                                color: 'var(--text-secondary)',
                                border: '1px solid var(--border-light)',
                                borderRadius: '6px',
                                fontSize: '0.78rem',
                                fontWeight: 500,
                                cursor: 'pointer'
                              }}
                            >
                              Clear All Filters
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ) : (
                    paginatedQueue.map(item => {
                      const p = item.party;
                      const phone = p?.contact_mobile_1_1 || p?.primary_mobile;
                      const isOverdue = item.next_due_date < todayStr;
                      const isDueToday = item.next_due_date === todayStr;
                      const latestCall = item.latestCall;
                      const opStatus = resolvePartnerOperationalStatus(p);

                      return (
                        <tr key={item.party_id} style={{ borderBottom: '1px solid var(--border-light)' }}>
                          <td style={{ padding: '0.85rem 1rem' }}>
                            <div style={{ fontWeight: 800, color: p?.party_type === 'Distributor' ? 'var(--spc-view-info)' : 'var(--spc-view-success)', fontSize: '0.9rem' }}>
                              {p?.distributor_code || p?.dealer_code || p?.party_universal_code}
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.25rem', flexWrap: 'wrap' }}>
                              <span style={{
                                display: 'inline-block',
                                fontSize: '0.68rem',
                                fontWeight: 700,
                                padding: '0.1rem 0.4rem',
                                borderRadius: '4px',
                                background: p?.party_type === 'Distributor' ? 'var(--spc-view-info-bg)' : 'var(--spc-view-success-bg)',
                                color: p?.party_type === 'Distributor' ? 'var(--spc-view-info)' : 'var(--spc-view-success)'
                              }}>
                                {p?.party_type || 'Partner'}
                              </span>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.2rem',
                                  fontSize: '0.68rem',
                                  fontWeight: 800,
                                  padding: '0.1rem 0.45rem',
                                  borderRadius: '4px',
                                  background: `color-mix(in srgb, ${opStatus.color} 13%, var(--spc-view-surface))`,
                                  color: `color-mix(in srgb, ${opStatus.color} 30%, var(--spc-view-text))`,
                                  border: `1px solid ${opStatus.border}`
                                }}
                                title={`S08 Operational Status: ${opStatus.label}${opStatus.substage ? ' (' + opStatus.substage + ')' : ''}`}
                              >
                                {opStatus.label}
                              </span>
                            </div>
                          </td>

                          <td style={{ padding: '0.85rem 1rem' }}>
                            <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.2rem' }}>
                              {p?.firm_name}
                            </div>
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                              <span>{p?.owner_name || p?.contact_person_name_1 || 'Principal'}</span>
                              <span>•</span>
                              <MaskedPhoneDisplay phone={phone} size="sm" />
                            </div>
                          </td>

                          <td style={{ padding: '0.85rem 1rem', fontSize: '0.82rem' }}>
                            <div style={{ fontWeight: 600 }}>{p?.district_name || 'District'}</div>
                            <div style={{ color: 'var(--text-secondary)' }}>{p?.state_name || 'State'}</div>
                          </td>

                          <td style={{ padding: '0.85rem 1rem', fontSize: '0.8rem' }}>
                            <div style={{ fontWeight: 700, color: 'var(--spc-view-info)' }}>
                              {item.frequency_type}
                            </div>
                            {item.preferred_time_slot && item.preferred_time_slot !== 'ANYTIME' && (
                              <div style={{ color: 'var(--text-secondary)', fontSize: '0.72rem', marginTop: '0.15rem' }}>
                                Slot: {item.preferred_time_slot}
                              </div>
                            )}
                          </td>

                          <td style={{ padding: '0.85rem 1rem' }}>
                            {isOverdue ? (
                              <span style={{
                                display: 'inline-block',
                                fontSize: '0.72rem',
                                fontWeight: 800,
                                padding: '0.2rem 0.55rem',
                                borderRadius: '4px',
                                background: 'var(--spc-view-danger-bg)',
                                color: 'var(--spc-view-danger)'
                              }}>
                                ⚠️ Overdue ({item.next_due_date})
                              </span>
                            ) : isDueToday ? (
                              <span style={{
                                display: 'inline-block',
                                fontSize: '0.72rem',
                                fontWeight: 800,
                                padding: '0.2rem 0.55rem',
                                borderRadius: '4px',
                                background: 'var(--spc-view-info-bg)',
                                color: 'var(--spc-view-info)'
                              }}>
                                🟢 Due Today ({item.next_due_date})
                              </span>
                            ) : (
                              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                                Upcoming: {item.next_due_date}
                              </span>
                            )}
                          </td>

                          {/* Last Interaction & Caller Column */}
                          <td style={{ padding: '0.85rem 1rem', fontSize: '0.8rem' }}>
                            {latestCall ? (
                              <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginBottom: '0.25rem', flexWrap: 'wrap' }}>
                                  {latestCall.call_status === 'ORDER_PLACED' && (
                                    <span style={{ fontSize: '0.72rem', fontWeight: 800, padding: '0.15rem 0.45rem', borderRadius: '4px', background: 'var(--spc-view-success-bg)', color: 'var(--spc-view-success)', border: '1px solid var(--spc-view-success-border)' }}>
                                      📦 Order Placed
                                    </span>
                                  )}
                                  {latestCall.call_status === 'NO_ORDER' && (
                                    <span style={{ fontSize: '0.72rem', fontWeight: 800, padding: '0.15rem 0.45rem', borderRadius: '4px', background: 'var(--spc-view-raised)', color: 'var(--spc-view-muted)', border: '1px solid var(--spc-view-border)' }}>
                                      ❌ Stock Full / No Order
                                    </span>
                                  )}
                                  {latestCall.call_status === 'RESCHEDULED' && (
                                    <span style={{ fontSize: '0.72rem', fontWeight: 800, padding: '0.15rem 0.45rem', borderRadius: '4px', background: 'var(--spc-view-warning-bg)', color: 'var(--spc-view-warning)', border: '1px solid var(--spc-view-warning-border)' }}>
                                      ⏰ Callback Later
                                    </span>
                                  )}
                                  {latestCall.call_status === 'UNREACHABLE' && (
                                    <span style={{ fontSize: '0.72rem', fontWeight: 800, padding: '0.15rem 0.45rem', borderRadius: '4px', background: 'var(--spc-view-danger-bg)', color: 'var(--spc-view-danger)', border: '1px solid var(--spc-view-danger-border)' }}>
                                      📵 Ringing / Unreachable
                                    </span>
                                  )}
                                  {latestCall.generated_order_no && (
                                    <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--spc-view-info)' }}>
                                      #{latestCall.generated_order_no}
                                    </span>
                                  )}
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: 'var(--text-secondary)', fontSize: '0.74rem' }}>
                                  <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                                    👤 {latestCall.assigned_caller_name || 'Agent'}
                                  </span>
                                  <span>•</span>
                                  <span>🕒 {formatISTDateTime(latestCall.created_at)}</span>
                                </div>
                                {latestCall.notes && (
                                  <div style={{ fontSize: '0.72rem', color: 'var(--spc-view-muted)', marginTop: '0.2rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '210px' }} title={latestCall.notes}>
                                    📝 {latestCall.notes}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div style={{ color: 'var(--spc-view-muted)', fontSize: '0.76rem', fontStyle: 'italic' }}>
                                — Never Contacted —
                              </div>
                            )}
                          </td>

                          {/* Dial & Actions Column */}
                          <td style={{ padding: '0.85rem 1rem', textAlign: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}>
                              <button
                                type="button"
                                onClick={() => openCallModal(item, 'ORDER_PLACED')}
                                disabled={loadingProducts}
                                style={{
                                  padding: '0.42rem 0.8rem',
                                  background: 'var(--spc-view-success-fill)',
                                  border: 'none',
                                  color: '#fff',
                                  borderRadius: '6px',
                                  fontSize: '0.78rem',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.35rem',
                                  whiteSpace: 'nowrap'
                                }}
                              >
                                <Package size={13} />
                                Order Punch
                              </button>

                              <button
                                type="button"
                                onClick={() => openHistoryDrawer(item)}
                                style={{
                                  padding: '0.4rem 0.6rem',
                                  background: 'var(--bg-primary)',
                                  border: '1px solid var(--border-light)',
                                  color: 'var(--text-primary)',
                                  borderRadius: '6px',
                                  fontSize: '0.74rem',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.25rem'
                                }}
                                title="View historical call log"
                              >
                                <History size={12} />
                                <span>{item.callCount || 0}</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Standard Table Pagination for Queue */}
            <StandardTablePagination
              style={{ '--accent-color': 'var(--channel-action-fill)' }}
              currentPage={queuePage}
              totalRecords={filteredQueue.length}
              pageSize={queuePageSize}
              onPageChange={setQueuePage}
              onPageSizeChange={setQueuePageSize}
            />
          </div>
        </>
      )}

      {/* VIEW MODE 2: TODAY'S CALL LOG LEDGER */}
      {viewMode === 'LEDGER' && (
        <>
          {/* Summary Metric Cards for Today's Calls */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
            gap: '0.75rem',
            marginBottom: '1rem'
          }}>
            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '10px', padding: '0.85rem 1rem' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>
                {ledgerDatePreset === 'today' ? "Today's Total Calls" : "Total Calls Recorded"}
              </div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)', marginTop: '0.2rem' }}>{ledgerMetrics.totalCalls}</div>
            </div>

            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--spc-view-success-border)', borderRadius: '10px', padding: '0.85rem 1rem' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--spc-view-success)', fontWeight: 600, textTransform: 'uppercase' }}>Orders Placed</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--spc-view-success)', marginTop: '0.2rem' }}>
                {ledgerMetrics.orderCount}
                <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginLeft: '0.4rem' }}>
                  (₹{ledgerMetrics.totalValue.toLocaleString('en-IN')})
                </span>
              </div>
            </div>

            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '10px', padding: '0.85rem 1rem' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--spc-view-muted)', fontWeight: 600, textTransform: 'uppercase' }}>Stock Full / No Order</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--spc-view-muted)', marginTop: '0.2rem' }}>{ledgerMetrics.noOrders}</div>
            </div>

            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '10px', padding: '0.85rem 1rem' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--spc-view-warning)', fontWeight: 600, textTransform: 'uppercase' }}>Callbacks Scheduled</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--spc-view-warning)', marginTop: '0.2rem' }}>{ledgerMetrics.callbacks}</div>
            </div>

            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '10px', padding: '0.85rem 1rem' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--spc-view-danger)', fontWeight: 600, textTransform: 'uppercase' }}>Ringing / Unreachable</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--spc-view-danger)', marginTop: '0.2rem' }}>{ledgerMetrics.unreachable}</div>
            </div>

            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--spc-view-info-border)', borderRadius: '10px', padding: '0.85rem 1rem' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--spc-view-info)', fontWeight: 600, textTransform: 'uppercase' }}>Conversion Rate</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--spc-view-info)', marginTop: '0.2rem' }}>{ledgerMetrics.conversionRate}%</div>
            </div>
          </div>

          {/* Ledger Search & Filter */}
          <div style={{
            background: 'var(--bg-surface)',
            padding: '0.85rem 1rem',
            borderRadius: '10px',
            marginBottom: '1rem',
            border: '1px solid var(--border-light)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flex: '1 1 300px', maxWidth: '420px' }}>
              <div style={{ position: 'relative', width: '100%' }}>
                <Search size={15} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--text-secondary)' }} />
                <input
                  type="text"
                  value={ledgerSearch}
                  onChange={e => { setLedgerSearch(e.target.value); setLedgerPage(1); }}
                  placeholder="Filter by Partner, Calling Employee, Order #..."
                  style={{
                    width: '100%',
                    padding: '0.5rem 0.65rem 0.5rem 2.2rem',
                    background: 'var(--bg-primary)',
                    border: '1px solid var(--border-light)',
                    borderRadius: '8px',
                    color: 'var(--text-primary)',
                    fontSize: '0.84rem'
                  }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              {/* Quick Date Presets */}
              <DateRangePicker
                preset={ledgerDatePreset}
                startDate={ledgerStartDate}
                endDate={ledgerEndDate}
                allowAllTime={true}
                title="Filter Call Log Ledger by Date"
                onChange={handleDateRangeChange}
              />

              {/* Outcome Filter */}
              <select
                value={ledgerOutcomeFilter}
                onChange={e => { setLedgerOutcomeFilter(e.target.value); setLedgerPage(1); }}
                style={{
                  padding: '0.5rem 0.75rem',
                  background: 'var(--bg-primary)',
                  border: '1px solid var(--border-light)',
                  borderRadius: '8px',
                  color: 'var(--text-primary)',
                  fontSize: '0.82rem'
                }}
              >
                <option value="ALL">All Outcomes ({todayLedger.length})</option>
                <option value="ORDER_PLACED">📦 Order Placed ({ledgerMetrics.orderCount})</option>
                <option value="NO_ORDER">❌ Stock Full / No Order ({ledgerMetrics.noOrders})</option>
                <option value="RESCHEDULED">⏰ Callback Later ({ledgerMetrics.callbacks})</option>
                <option value="UNREACHABLE">📵 Ringing / Unreachable ({ledgerMetrics.unreachable})</option>
              </select>

              {/* Export to Excel Button */}
              <button
                type="button"
                onClick={exportLedgerToExcel}
                disabled={exportingExcel || filteredLedger.length === 0}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  padding: '0.5rem 0.9rem',
                  background: 'var(--spc-view-success-fill)',
                  border: 'none',
                  borderRadius: '8px',
                  color: '#ffffff',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: (exportingExcel || filteredLedger.length === 0) ? 'not-allowed' : 'pointer',
                  opacity: (exportingExcel || filteredLedger.length === 0) ? 0.6 : 1,
                  boxShadow: '0 2px 4px rgba(16,185,129,0.2)',
                  whiteSpace: 'nowrap'
                }}
                title="Export filtered call log ledger to Excel (.xlsx)"
              >
                {exportingExcel ? (
                  <>
                    <RefreshCw size={14} className="animate-spin" />
                    <span>Exporting...</span>
                  </>
                ) : (
                  <>
                    <FileSpreadsheet size={14} />
                    <span>Export Excel</span>
                  </>
                )}
              </button>

              {/* Refresh Ledger Button */}
              <button
                type="button"
                onClick={() => loadLedger()}
                disabled={loadingLedger}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  padding: '0.5rem 0.75rem',
                  background: 'var(--bg-primary)',
                  border: '1px solid var(--border-light)',
                  borderRadius: '8px',
                  color: 'var(--text-secondary)',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  cursor: loadingLedger ? 'not-allowed' : 'pointer',
                  whiteSpace: 'nowrap'
                }}
                title="Refresh ledger records"
              >
                <RefreshCw size={13} className={loadingLedger ? 'animate-spin' : ''} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {/* Ledger Table with Sticky Header */}
          <div style={{
            background: 'var(--bg-surface)',
            borderRadius: '12px',
            border: '1px solid var(--border-light)',
            overflow: 'hidden',
            width: '100%',
            display: 'flex',
            flexDirection: 'column'
          }}>
            <div style={{ overflow: 'auto', maxHeight: 'calc(100vh - 310px)', minHeight: '380px', width: '100%' }}>
              <table style={{ width: '100%', minWidth: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.84rem' }}>
                <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)' }}>
                  <tr style={{ background: 'var(--bg-surface)', borderBottom: '1px solid var(--border-light)', color: 'var(--text-secondary)' }}>
                    <th style={{ width: `${ledgerWidths.call_time}px`, padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                      Call Time (IST)
                      <ColumnResizer onMouseDown={e => startLedgerResize('call_time', e)} onDoubleClick={() => resetLedgerWidths()} />
                    </th>
                    <th style={{ width: `${ledgerWidths.partner}px`, padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                      Channel Partner
                      <ColumnResizer onMouseDown={e => startLedgerResize('partner', e)} onDoubleClick={() => resetLedgerWidths()} />
                    </th>
                    <th style={{ width: `${ledgerWidths.caller}px`, padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                      Calling Emp
                      <ColumnResizer onMouseDown={e => startLedgerResize('caller', e)} onDoubleClick={() => resetLedgerWidths()} />
                    </th>
                    <th style={{ width: `${ledgerWidths.outcome}px`, padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                      Call Outcome
                      <ColumnResizer onMouseDown={e => startLedgerResize('outcome', e)} onDoubleClick={() => resetLedgerWidths()} />
                    </th>
                    <th style={{ width: `${ledgerWidths.details}px`, padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                      Details / Order Punch
                      <ColumnResizer onMouseDown={e => startLedgerResize('details', e)} onDoubleClick={() => resetLedgerWidths()} />
                    </th>
                    <th style={{ width: `${ledgerWidths.notes}px`, padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                      Conversation Notes
                      <ColumnResizer onMouseDown={e => startLedgerResize('notes', e)} onDoubleClick={() => resetLedgerWidths()} />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLedger.length === 0 ? (
                    <tr>
                      <td colSpan="6" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                        {loadingLedger ? 'Loading call records...' : 'No calls recorded matching current filter and date range.'}
                      </td>
                    </tr>
                  ) : (
                    paginatedLedger.map(log => {
                      const p = log.party;
                      return (
                        <tr key={log.id} style={{ borderBottom: '1px solid var(--border-light)' }}>
                          <td style={{ padding: '0.85rem 1rem', whiteSpace: 'nowrap', fontWeight: 600, color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                            🕒 {formatISTDateTime(log.created_at)}
                          </td>

                          <td style={{ padding: '0.85rem 1rem' }}>
                            <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                              {p?.firm_name || 'Partner ID: ' + log.party_id.slice(0, 8)}
                            </div>
                            <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                              {p?.owner_name} • {p?.district_name}
                            </div>
                          </td>

                          <td style={{ padding: '0.85rem 1rem' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontWeight: 700, color: 'var(--text-primary)', fontSize: '0.82rem' }}>
                              <User size={13} style={{ color: 'var(--spc-view-info)' }} />
                              {log.assigned_caller_name || 'Agent'}
                            </div>
                          </td>

                          <td style={{ padding: '0.85rem 1rem' }}>
                            {log.call_status === 'ORDER_PLACED' && (
                              <span style={{ fontSize: '0.72rem', fontWeight: 800, padding: '0.2rem 0.55rem', borderRadius: '4px', background: 'var(--spc-view-success-bg)', color: 'var(--spc-view-success)', border: '1px solid var(--spc-view-success-border)' }}>
                                📦 Order Placed
                              </span>
                            )}
                            {log.call_status === 'NO_ORDER' && (
                              <span style={{ fontSize: '0.72rem', fontWeight: 800, padding: '0.2rem 0.55rem', borderRadius: '4px', background: 'var(--spc-view-raised)', color: 'var(--spc-view-muted)', border: '1px solid var(--spc-view-border)' }}>
                                ❌ Stock Full / No Order
                              </span>
                            )}
                            {log.call_status === 'RESCHEDULED' && (
                              <span style={{ fontSize: '0.72rem', fontWeight: 800, padding: '0.2rem 0.55rem', borderRadius: '4px', background: 'var(--spc-view-warning-bg)', color: 'var(--spc-view-warning)', border: '1px solid var(--spc-view-warning-border)' }}>
                                ⏰ Callback Later
                              </span>
                            )}
                            {log.call_status === 'UNREACHABLE' && (
                              <span style={{ fontSize: '0.72rem', fontWeight: 800, padding: '0.2rem 0.55rem', borderRadius: '4px', background: 'var(--spc-view-danger-bg)', color: 'var(--spc-view-danger)', border: '1px solid var(--spc-view-danger-border)' }}>
                                📵 Ringing / Unreachable
                              </span>
                            )}
                          </td>

                          <td style={{ padding: '0.85rem 1rem', fontSize: '0.8rem' }}>
                            {log.is_order_placed ? (
                              <div>
                                <span style={{ fontWeight: 800, color: 'var(--spc-view-info)' }}>#{log.generated_order_no}</span>
                                {Array.isArray(log.order_line_items) && log.order_line_items.length > 0 && (
                                  <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                                    {log.order_line_items.map(it => `${it.product} (x${it.qty})`).join(', ')}
                                  </div>
                                )}
                              </div>
                            ) : log.no_order_reason ? (
                              <div style={{ color: 'var(--text-secondary)' }}>
                                {log.no_order_reason}
                              </div>
                            ) : log.rescheduled_time ? (
                              <div style={{ color: 'var(--spc-view-warning)', fontWeight: 600 }}>
                                Callback at: {formatRescheduledDisplay(log.rescheduled_time)}
                              </div>
                            ) : (
                              <span style={{ color: 'var(--spc-view-muted)' }}>—</span>
                            )}
                          </td>

                          <td style={{ padding: '0.85rem 1rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                            {log.notes || '—'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Standard Table Pagination for Ledger */}
            <StandardTablePagination
              style={{ '--accent-color': 'var(--channel-action-fill)' }}
              currentPage={ledgerPage}
              totalRecords={filteredLedger.length}
              pageSize={ledgerPageSize}
              onPageChange={setLedgerPage}
              onPageSizeChange={setLedgerPageSize}
            />
          </div>
        </>
      )}

      {/* MODAL 1: CALL LOG & ORDER PUNCH MODAL */}
      {selectedParty && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.7)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '1rem'
        }}>
          <div style={{
            '--text-secondary': 'color-mix(in srgb, var(--spc-view-muted) 75%, var(--spc-view-text))',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            borderRadius: '16px',
            width: '95vw',
            maxWidth: '960px',
            maxHeight: '92vh',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: '0 25px 60px rgba(0,0,0,0.6)',
            overflow: 'hidden'
          }}>
            <div style={{
              padding: '1.2rem 1.5rem',
              borderBottom: '1px solid var(--border-light)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: 'linear-gradient(135deg, var(--spc-view-success-bg) 0%, transparent 100%)'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                  Record Order Follow-up Call
                </h3>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.2rem', display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <span>{selectedParty.party?.firm_name} • {selectedParty.party?.owner_name} ({selectedParty.party?.primary_mobile})</span>
                  {selectedParty.party?.our_company && (
                    <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '1px 6px', borderRadius: '4px', background: 'var(--spc-view-info-bg)', color: 'var(--spc-view-info)', border: '1px solid var(--spc-view-info-border)' }}>
                      Branch: {selectedParty.party?.our_company}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedParty(null)}
                style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '1.2rem' }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmitCall} style={{ padding: '1.5rem', overflowY: 'auto' }}>
              {/* Caller Identity Bar */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0.5rem 0.85rem',
                background: 'var(--spc-view-info-bg)',
                border: '1px solid var(--spc-view-info-border)',
                borderRadius: '8px',
                marginBottom: '1.2rem',
                fontSize: '0.78rem'
              }}>
                <span style={{ color: 'var(--text-secondary)' }}>Calling Executive:</span>
                <span style={{ fontWeight: 700, color: 'var(--spc-view-info)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <User size={13} /> {userName || 'Admin'}
                </span>
              </div>

              {/* Outcome Selector */}
              <div style={{ marginBottom: '1.25rem' }}>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.4rem' }}>
                  Call Outcome / Disposition *
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '0.65rem' }}>
                  {[
                    { id: 'ORDER_PLACED', label: '📦 Order Placed', color: '#10b981' },
                    { id: 'NO_ORDER', label: '❌ Stock Full / No Order', color: '#94a3b8' },
                    { id: 'RESCHEDULED', label: '⏰ Callback Later', color: '#f59e0b' },
                    { id: 'UNREACHABLE', label: '📵 Ringing / Unreachable', color: '#ef4444' }
                  ].map(opt => {
                    const isSelected = callOutcome === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setCallOutcome(opt.id)}
                        style={{
                          padding: '0.65rem 0.75rem',
                          borderRadius: '8px',
                          border: isSelected ? `2px solid ${opt.color}` : '1px solid var(--border-light)',
                          background: isSelected ? `color-mix(in srgb, ${opt.color} 13%, var(--spc-view-surface))` : 'var(--bg-primary)',
                          color: isSelected ? `color-mix(in srgb, ${opt.color} 30%, var(--spc-view-text))` : 'var(--text-secondary)',
                          fontWeight: 700,
                          fontSize: '0.8rem',
                          cursor: 'pointer',
                          textAlign: 'center',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* DISPOSITION 1: ORDER PLACED */}
              {callOutcome === 'ORDER_PLACED' && (
                <div style={{
                  background: 'var(--spc-view-success-bg)',
                  border: '1px solid var(--spc-view-success-border)',
                  borderRadius: '10px',
                  padding: '1rem',
                  marginBottom: '1.25rem'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <div style={{ fontSize: '0.88rem', fontWeight: 800, color: 'var(--spc-view-success)', letterSpacing: '0.02em' }}>
                        PUNCH SALES ORDER ITEMS
                      </div>
                      {availableProducts.length > 0 ? (
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.25rem',
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          padding: '0.2rem 0.55rem',
                          borderRadius: '6px',
                          background: 'var(--spc-view-success-bg)',
                          color: 'var(--spc-view-success)',
                          border: '1px solid var(--spc-view-success-border)'
                        }}>
                          <Sparkles size={12} /> Auto-synced with Settings ({availableProducts.length} Products{selectedParty?.party?.our_company ? ` • ${selectedParty.party.our_company}` : ''})
                        </span>
                      ) : (
                        <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                          (Default Catalog)
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleAddItem}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        padding: '0.35rem 0.8rem',
                        background: 'var(--spc-view-success-bg)',
                        border: '1px solid var(--spc-view-success-border)',
                        color: 'var(--spc-view-success)',
                        borderRadius: '6px',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      <Plus size={14} /> Add Line Item
                    </button>
                  </div>

                  {/* Column Headers */}
                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(280px, 1fr) 90px 125px 120px 36px',
                    gap: '0.65rem',
                    padding: '0 0.35rem 0.4rem 0.35rem',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    color: 'var(--text-secondary)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.03em'
                  }}>
                    <div>Product / Model (Search by name or SKU)</div>
                    <div style={{ textAlign: 'center' }}>Qty</div>
                    <div style={{ textAlign: 'right' }}>Rate (₹)</div>
                    <div style={{ textAlign: 'right' }}>Subtotal</div>
                    <div></div>
                  </div>

                  {/* Order Line Items */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                    {orderItems.map((item, idx) => {
                      const itemSubtotal = (Number(item.qty) || 0) * (Number(item.rate) || 0);
                      return (
                        <div
                          key={idx}
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'minmax(280px, 1fr) 90px 125px 120px 36px',
                            gap: '0.65rem',
                            alignItems: 'center'
                          }}
                        >
                          <SearchableProductSelect
                            products={availableProducts.length > 0 ? availableProducts : PRODUCT_GROUPS}
                            value={item.product}
                            onChange={(prod) => handleProductSelect(idx, prod)}
                            onSelectNext={() => focusQtyInput(idx)}
                            placeholder="Type to search product or SKU..."
                          />

                          <input
                            ref={el => (qtyInputRefs.current[idx] = el)}
                            type="number"
                            min="1"
                            placeholder="Qty"
                            value={item.qty}
                            onChange={e => handleItemChange(idx, 'qty', e.target.value)}
                            style={{
                              padding: '0.52rem 0.65rem',
                              background: 'var(--bg-primary)',
                              border: '1px solid var(--border-light)',
                              borderRadius: '8px',
                              color: 'var(--text-primary)',
                              fontSize: '0.82rem',
                              fontWeight: 600,
                              textAlign: 'center',
                              boxSizing: 'border-box',
                              width: '100%'
                            }}
                          />

                          <input
                            type="number"
                            min="0"
                            placeholder="Rate ₹"
                            value={item.rate}
                            onChange={e => handleItemChange(idx, 'rate', e.target.value)}
                            style={{
                              padding: '0.52rem 0.65rem',
                              background: 'var(--bg-primary)',
                              border: '1px solid var(--border-light)',
                              borderRadius: '8px',
                              color: 'var(--text-primary)',
                              fontSize: '0.82rem',
                              fontWeight: 600,
                              textAlign: 'right',
                              boxSizing: 'border-box',
                              width: '100%'
                            }}
                          />

                          <div style={{
                            padding: '0.52rem 0.65rem',
                            fontSize: '0.82rem',
                            fontWeight: 700,
                            color: 'var(--spc-view-success)',
                            textAlign: 'right',
                            background: 'var(--spc-view-success-bg)',
                            borderRadius: '8px',
                            border: '1px solid var(--spc-view-success-border)'
                          }}>
                            ₹{itemSubtotal.toLocaleString('en-IN')}
                          </div>

                          {orderItems.length > 1 ? (
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(idx)}
                              title="Remove item"
                              style={{
                                background: 'var(--spc-view-danger-bg)',
                                border: '1px solid var(--spc-view-danger-border)',
                                color: 'var(--spc-view-danger)',
                                cursor: 'pointer',
                                borderRadius: '6px',
                                padding: '0.45rem',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center'
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          ) : (
                            <div />
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Order Total Summary Bar */}
                  <div style={{
                    marginTop: '0.85rem',
                    padding: '0.65rem 1rem',
                    background: 'var(--spc-view-success-bg)',
                    border: '1px solid var(--spc-view-success-border)',
                    borderRadius: '8px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '0.5rem'
                  }}>
                    <div style={{ display: 'flex', gap: '1.2rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      <span>Total Lines: <strong style={{ color: 'var(--text-primary)' }}>{orderItems.length}</strong></span>
                      <span>Total Units: <strong style={{ color: 'var(--text-primary)' }}>{orderTotalQuantity}</strong></span>
                    </div>
                    <div style={{ fontSize: '0.92rem', fontWeight: 800, color: 'var(--spc-view-success)' }}>
                      Order Estimated Total: ₹{orderTotalAmount.toLocaleString('en-IN')}
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginTop: '0.75rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.76rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                        Billing Mode
                      </label>
                      <select
                        value={billingRoute}
                        onChange={e => setBillingRoute(e.target.value)}
                        style={{ width: '100%', padding: '0.55rem', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', borderRadius: '6px', color: 'var(--text-primary)', fontSize: '0.8rem' }}
                      >
                        <option value="DIRECT_COMPANY_BILLING">🏢 Direct Company Billing</option>
                        <option value="DISTRIBUTOR_BILLED">👑 Distributor Billed</option>
                        <option value="DEALER_BILLED">🏬 Dealer Billed</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.76rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                        Preferred Dispatch Date
                      </label>
                      <input
                        type="date"
                        min={todayStr}
                        value={preferredDispatchDate}
                        onChange={e => setPreferredDispatchDate(e.target.value)}
                        style={{ width: '100%', padding: '0.55rem', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', borderRadius: '6px', color: 'var(--text-primary)', fontSize: '0.8rem' }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* DISPOSITION 2: STOCK FULL / NO ORDER */}
              {callOutcome === 'NO_ORDER' && (
                <div style={{
                  background: 'var(--spc-view-raised)',
                  border: '1px solid var(--spc-view-border)',
                  borderRadius: '10px',
                  padding: '1rem',
                  marginBottom: '1.25rem'
                }}>
                  <div style={{ marginBottom: '0.85rem' }}>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                      Specific Reason for No Order *
                    </label>
                    <select
                      value={noOrderReason}
                      onChange={e => setNoOrderReason(e.target.value)}
                      style={{ width: '100%', padding: '0.6rem 0.8rem', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '0.85rem' }}
                    >
                      <option value="STOCK_FULL">📦 Adequate Stock in Godown (Pichhla maal bacha hai)</option>
                      <option value="PAYMENT_ISSUE">💸 Pending Ledger Payment / Credit Shortage</option>
                      <option value="DEMAND_LOW">🌾 Off-Season / Slow Retail Farmer Demand</option>
                      <option value="COMPETITOR">🔄 Purchased from Competitor Brand</option>
                      <option value="PRICE_ISSUE">🏷️ Price / Scheme Mismatch</option>
                      <option value="OTHER">📝 Other Reason</option>
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.76rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                      Estimated Next Requirement Date (Optional)
                    </label>
                    <input
                      type="date"
                      min={todayStr}
                      value={nextRequirementDate}
                      onChange={e => setNextRequirementDate(e.target.value)}
                      style={{ width: '100%', padding: '0.55rem', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', borderRadius: '6px', color: 'var(--text-primary)', fontSize: '0.8rem' }}
                    />
                  </div>
                </div>
              )}

              {/* DISPOSITION 3: CALLBACK LATER */}
              {callOutcome === 'RESCHEDULED' && (
                <div style={{
                  background: 'var(--spc-view-warning-bg)',
                  border: '1px solid var(--spc-view-warning-border)',
                  borderRadius: '10px',
                  padding: '1rem',
                  marginBottom: '1.25rem'
                }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                        Callback Date *
                      </label>
                      <input
                        type="date"
                        required
                        min={todayStr}
                        value={rescheduleDate}
                        onChange={e => setRescheduleDate(e.target.value)}
                        style={{ width: '100%', padding: '0.55rem', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', borderRadius: '6px', color: 'var(--text-primary)', fontSize: '0.82rem' }}
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                        Target Time Slot
                      </label>
                      <select
                        value={rescheduleTimeSlot}
                        onChange={e => setRescheduleTimeSlot(e.target.value)}
                        style={{ width: '100%', padding: '0.55rem', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', borderRadius: '6px', color: 'var(--text-primary)', fontSize: '0.82rem' }}
                      >
                        <option value="10:00 AM - 12:00 PM">🌅 Morning (10:00 AM - 12:00 PM)</option>
                        <option value="12:00 PM - 02:00 PM">☀️ Afternoon (12:00 PM - 02:00 PM)</option>
                        <option value="02:00 PM - 04:00 PM">🌤️ Mid-Day (02:00 PM - 04:00 PM)</option>
                        <option value="04:00 PM - 06:00 PM">🌇 Evening (04:00 PM - 06:00 PM)</option>
                        <option value="06:00 PM - 08:00 PM">🌙 Late Evening (06:00 PM - 08:00 PM)</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* DISPOSITION 4: RINGING / UNREACHABLE */}
              {callOutcome === 'UNREACHABLE' && (
                <div style={{
                  background: 'var(--spc-view-danger-bg)',
                  border: '1px solid var(--spc-view-danger-border)',
                  borderRadius: '10px',
                  padding: '1rem',
                  marginBottom: '1.25rem'
                }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                        Attempt Status *
                      </label>
                      <select
                        value={unreachableSubReason}
                        onChange={e => setUnreachableSubReason(e.target.value)}
                        style={{ width: '100%', padding: '0.55rem', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', borderRadius: '6px', color: 'var(--text-primary)', fontSize: '0.82rem' }}
                      >
                        <option value="RINGING_NO_ANSWER">📳 Ringing but Not Answering</option>
                        <option value="SWITCHED_OFF">📴 Switched Off / Out of Coverage</option>
                        <option value="BUSY">📞 Line Busy / Call Waiting</option>
                        <option value="WRONG_NUMBER">🚫 Invalid / Wrong Number</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                        Auto-Retry Strategy
                      </label>
                      <select
                        value={unreachableRetryOption}
                        onChange={e => setUnreachableRetryOption(e.target.value)}
                        style={{ width: '100%', padding: '0.55rem', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', borderRadius: '6px', color: 'var(--text-primary)', fontSize: '0.82rem' }}
                      >
                        <option value="RETRY_2_HOURS">⏳ Retry in 2 Hours (Keep in Queue)</option>
                        <option value="RETRY_TOMORROW">📅 Retry Tomorrow</option>
                        <option value="NO_RETRY">⏹️ Standard Next Cycle</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* Call Notes & Observations */}
              <div style={{ marginBottom: '1.25rem' }}>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                  Conversation Notes &amp; Observations
                </label>
                <textarea
                  rows="2"
                  value={callNotes}
                  onChange={e => setCallNotes(e.target.value)}
                  placeholder="Notes from customer call..."
                  style={{ width: '100%', padding: '0.6rem 0.8rem', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '0.88rem' }}
                />
              </div>

              {feedbackSuccess && (
                <div style={{ padding: '0.65rem 1rem', background: 'var(--spc-view-success-bg)', border: '1px solid var(--spc-view-success-border)', color: 'var(--spc-view-success)', borderRadius: '8px', marginBottom: '1rem', fontSize: '0.84rem' }}>
                  {feedbackSuccess}
                </div>
              )}

              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingTop: '0.85rem',
                borderTop: '1px solid var(--border-light)',
                marginTop: '1rem',
                flexWrap: 'wrap',
                gap: '0.75rem'
              }}>
                <div>
                  {callOutcome === 'ORDER_PLACED' && orderTotalAmount > 0 && (
                    <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--spc-view-success)' }}>
                      Booking: {orderTotalQuantity} Units • ₹{orderTotalAmount.toLocaleString('en-IN')}
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', gap: '0.75rem' }}>
                  <button
                    type="button"
                    onClick={() => setSelectedParty(null)}
                    style={{ padding: '0.6rem 1.25rem', background: 'transparent', border: '1px solid var(--border-light)', color: 'var(--text-secondary)', borderRadius: '8px', cursor: 'pointer', fontSize: '0.84rem', fontWeight: 600 }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    style={{
                      padding: '0.6rem 1.6rem',
                      background: callOutcome === 'ORDER_PLACED'
                        ? 'var(--spc-view-success-fill)'
                        : 'var(--channel-action-fill)',
                      border: 'none',
                      color: '#fff',
                      fontWeight: 700,
                      borderRadius: '8px',
                      cursor: saving ? 'not-allowed' : 'pointer',
                      fontSize: '0.86rem',
                      boxShadow: callOutcome === 'ORDER_PLACED' ? '0 4px 12px rgba(16,185,129,0.25)' : '0 4px 12px rgba(37,99,235,0.25)'
                    }}
                  >
                    {saving ? 'Saving...' : callOutcome === 'ORDER_PLACED' ? 'Book Sales Order' : 'Record Call Log'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: PARTY CALL HISTORY DRAWER */}
      {historyParty && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.65)',
          backdropFilter: 'blur(3px)',
          display: 'flex',
          justifyContent: 'flex-end',
          zIndex: 9999
        }}>
          <div style={{
            background: 'var(--bg-surface)',
            borderLeft: '1px solid var(--border-light)',
            width: '100%',
            maxWidth: '520px',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: '-10px 0 30px rgba(0,0,0,0.5)',
            animation: 'fadeInRight 0.2s ease-out'
          }}>
            {/* Drawer Header */}
            <div style={{
              padding: '1.25rem 1.5rem',
              borderBottom: '1px solid var(--border-light)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: 'rgba(255,255,255,0.02)'
            }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <History size={16} style={{ color: 'var(--spc-view-info)' }} />
                  <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                    Call Audit History
                  </h3>
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                  {historyParty.party?.firm_name} ({historyParty.party?.distributor_code || historyParty.party?.dealer_code || historyParty.party?.party_universal_code})
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHistoryParty(null)}
                style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '1.25rem' }}
              >
                ✕
              </button>
            </div>

            {/* Drawer Body - Timeline */}
            <div style={{ padding: '1.5rem', overflowY: 'auto', flex: 1 }}>
              {loadingHistory ? (
                <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-secondary)' }}>
                  <RefreshCw size={24} className="animate-spin" style={{ margin: '0 auto 0.75rem' }} />
                  <div>Loading complete call history...</div>
                </div>
              ) : historyLogs.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--spc-view-muted)' }}>
                  <PhoneOff size={32} style={{ margin: '0 auto 0.75rem', opacity: 0.4 }} />
                  <div style={{ fontWeight: 600 }}>No prior calls logged yet for this partner.</div>
                  <div style={{ fontSize: '0.78rem', marginTop: '0.35rem' }}>
                    Click &ldquo;Call&rdquo; in the queue to record the first conversation.
                  </div>
                </div>
              ) : (
                <div style={{ position: 'relative', paddingLeft: '1.5rem', borderLeft: '2px solid var(--border-light)' }}>
                  {historyLogs.map(log => {
                    const isOrder = log.is_order_placed;
                    return (
                      <div key={log.id} style={{ position: 'relative', marginBottom: '1.75rem' }}>
                        {/* Timeline Node Dot */}
                        <div style={{
                          position: 'absolute',
                          left: '-1.95rem',
                          top: '0.15rem',
                          width: '14px',
                          height: '14px',
                          borderRadius: '50%',
                          background: isOrder ? 'var(--spc-view-success)' : log.call_status === 'RESCHEDULED' ? 'var(--spc-view-warning)' : log.call_status === 'UNREACHABLE' ? 'var(--spc-view-danger-fill)' : 'var(--spc-view-raised)',
                          border: '3px solid var(--bg-surface)'
                        }} />

                        {/* Timeline Card */}
                        <div style={{
                          background: 'var(--bg-primary)',
                          border: '1px solid var(--border-light)',
                          borderRadius: '10px',
                          padding: '0.85rem 1rem'
                        }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem', flexWrap: 'wrap', gap: '0.4rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                              {log.call_status === 'ORDER_PLACED' && (
                                <span style={{ fontSize: '0.72rem', fontWeight: 800, padding: '0.15rem 0.45rem', borderRadius: '4px', background: 'var(--spc-view-success-bg)', color: 'var(--spc-view-success)' }}>
                                  📦 Order Placed
                                </span>
                              )}
                              {log.call_status === 'NO_ORDER' && (
                                <span style={{ fontSize: '0.72rem', fontWeight: 800, padding: '0.15rem 0.45rem', borderRadius: '4px', background: 'var(--spc-view-raised)', color: 'var(--spc-view-muted)' }}>
                                  ❌ Stock Full / No Order
                                </span>
                              )}
                              {log.call_status === 'RESCHEDULED' && (
                                <span style={{ fontSize: '0.72rem', fontWeight: 800, padding: '0.15rem 0.45rem', borderRadius: '4px', background: 'var(--spc-view-warning-bg)', color: 'var(--spc-view-warning)' }}>
                                  ⏰ Callback Later
                                </span>
                              )}
                              {log.call_status === 'UNREACHABLE' && (
                                <span style={{ fontSize: '0.72rem', fontWeight: 800, padding: '0.15rem 0.45rem', borderRadius: '4px', background: 'var(--spc-view-danger-bg)', color: 'var(--spc-view-danger)' }}>
                                  📵 Ringing / Unreachable
                                </span>
                              )}
                              {log.generated_order_no && (
                                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--spc-view-info)' }}>
                                  #{log.generated_order_no}
                                </span>
                              )}
                            </div>

                            <span style={{ fontSize: '0.72rem', color: 'var(--spc-view-muted)' }}>
                              🕒 {formatISTDateTime(log.created_at)}
                            </span>
                          </div>

                          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.4rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                            <User size={12} style={{ color: 'var(--spc-view-info)' }} />
                            <span>Caller: <strong style={{ color: 'var(--text-primary)' }}>{log.assigned_caller_name || 'Staff'}</strong></span>
                          </div>

                          {/* Order Details or Specific Reason */}
                          {isOrder && Array.isArray(log.order_line_items) && log.order_line_items.length > 0 && (
                            <div style={{
                              background: 'var(--spc-view-success-bg)',
                              border: '1px solid var(--spc-view-success-border)',
                              borderRadius: '6px',
                              padding: '0.5rem 0.75rem',
                              fontSize: '0.76rem',
                              marginBottom: '0.4rem'
                            }}>
                              <div style={{ fontWeight: 700, color: 'var(--spc-view-success)', marginBottom: '0.2rem' }}>Items Booked:</div>
                              {log.order_line_items.map((it, idx) => (
                                <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-primary)' }}>
                                  <span>• {it.product}</span>
                                  <span>x{it.qty} {it.rate ? `(@ ₹${Number(it.rate).toLocaleString('en-IN')})` : ''}</span>
                                </div>
                              ))}
                            </div>
                          )}

                          {log.no_order_reason && (
                            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                              <strong style={{ color: 'var(--text-primary)' }}>Reason:</strong> {log.no_order_reason}
                            </div>
                          )}

                          {log.rescheduled_time && (
                            <div style={{ fontSize: '0.76rem', color: 'var(--spc-view-warning)', marginBottom: '0.35rem' }}>
                              <strong>Callback Time:</strong> {formatRescheduledDisplay(log.rescheduled_time)}
                            </div>
                          )}

                          {log.notes && (
                            <div style={{ fontSize: '0.76rem', color: 'var(--spc-view-muted)', background: 'var(--bg-surface)', padding: '0.4rem 0.6rem', borderRadius: '6px' }}>
                              📝 &ldquo;{log.notes}&rdquo;
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
