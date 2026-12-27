'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Phone, MessageSquare, Plus, Search, Filter, CheckCircle2, Clock, AlertTriangle,
  RefreshCw, Building2, Package, Calendar, ArrowRight, Shield, Sparkles, User,
  History, ListOrdered, TrendingUp, Check, X, PhoneCall, PhoneOff, CalendarClock,
  FileSpreadsheet, Download, Trash2, IndianRupee
} from 'lucide-react';
import WorkspaceDataTable from '@/components/common/WorkspaceDataTable';
import { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import MobileCopyId from '@/components/common/MobileCopyId';
import { useCRMPageSize } from '@/components/common/CRMDesignSystem';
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
import { buildPartyContactEntries, extractAllPartyPhones } from '../Party/partyContactUtils';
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
  const [queuePageSize, setQueuePageSize] = useCRMPageSize(setQueuePage);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerPageSize, setLedgerPageSize] = useCRMPageSize(setLedgerPage);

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

  const [queueView, setQueueView] = useTableViewPreference('daily_queue_table_widths_v2');

  const [ledgerView, setLedgerView] = useTableViewPreference('daily_ledger_table_widths_v1');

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

        // Phone numbers (ALL CP1, CP2, CP3, Biz, alt, party_contacts, lead phones)
        const phones = extractAllPartyPhones(p).map(String);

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
    <div className="w-full">
      {/* Unified Bar 2: Queue / Ledger Toggle + Inline KPI Chips + Single Refresh + Table/Tiles */}
      <div className="crm-saas-card px-2.5 py-1.5 mb-2 flex items-center justify-between flex-wrap gap-2">
        <div className="crm-saas-pill-track shrink-0 max-w-full overflow-x-auto no-scrollbar flex-nowrap">
          <button
            type="button"
            onClick={() => setViewMode('QUEUE')}
            className={`border-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs cursor-pointer transition tabular-nums whitespace-nowrap shrink-0 ${
              viewMode === 'QUEUE'
                ? 'bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] font-semibold shadow-xs'
                : 'bg-transparent text-muted hover:text-ink font-medium'
            }`}
          >
            <Phone size={12} />
            <span>Queue ({filteredQueue.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setViewMode('LEDGER')}
            className={`border-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs cursor-pointer transition tabular-nums whitespace-nowrap shrink-0 ${
              viewMode === 'LEDGER'
                ? 'bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] font-semibold shadow-xs'
                : 'bg-transparent text-muted hover:text-ink font-medium'
            }`}
          >
            <History size={12} />
            <span>Call Log Ledger{ledgerLoaded ? ` (${todayLedger.length})` : ''}</span>
          </button>
        </div>

        {/* Inline Compact KPI Chips */}
        {viewMode === 'QUEUE' ? (
          <div className="flex items-center gap-1.5 flex-nowrap overflow-x-auto no-scrollbar max-w-full md:flex-wrap">
            <button
              type="button"
              onClick={() => setStatusFilter('DUE_TODAY')}
              className={`text-[12px] md:text-[11px] font-bold px-2 py-0.5 rounded-full border border-solid tabular-nums cursor-pointer transition whitespace-nowrap shrink-0 ${
                statusFilter === 'DUE_TODAY'
                  ? 'bg-sky-500/20 text-sky-700 dark:text-sky-300 border-sky-500/55 ring-1 ring-sky-500/30'
                  : 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/25 hover:bg-sky-500/15'
              }`}
            >
              Due Today: {kpis.dueToday}
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('OVERDUE')}
              className={`text-[12px] md:text-[11px] font-bold px-2 py-0.5 rounded-full border border-solid tabular-nums cursor-pointer transition whitespace-nowrap shrink-0 ${
                statusFilter === 'OVERDUE'
                  ? 'bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/55 ring-1 ring-red-500/30'
                  : 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/25 hover:bg-red-500/15'
              }`}
            >
              Overdue: {kpis.overdue}
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('COMPLETED_TODAY')}
              className={`text-[12px] md:text-[11px] font-bold px-2 py-0.5 rounded-full border border-solid tabular-nums cursor-pointer transition whitespace-nowrap shrink-0 ${
                statusFilter === 'COMPLETED_TODAY'
                  ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/55 ring-1 ring-emerald-500/30'
                  : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25 hover:bg-emerald-500/15'
              }`}
            >
              Done: {kpis.completedToday}
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('ALL')}
              className={`text-[12px] md:text-[11px] font-bold px-2 py-0.5 rounded-full border border-solid tabular-nums cursor-pointer transition whitespace-nowrap shrink-0 ${
                statusFilter === 'ALL'
                  ? 'bg-violet-500/20 text-violet-700 dark:text-violet-300 border-violet-500/55 ring-1 ring-violet-500/30'
                  : 'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/25 hover:bg-violet-500/15'
              }`}
            >
              Network: {kpis.total}
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 flex-nowrap overflow-x-auto no-scrollbar max-w-full md:flex-wrap">
            <span className="text-[12px] md:text-[11px] font-bold px-2 py-0.5 rounded-full border border-solid border-line bg-raised text-ink tabular-nums whitespace-nowrap shrink-0">
              Calls: {ledgerMetrics.totalCalls}
            </span>
            <span className="text-[12px] md:text-[11px] font-bold px-2 py-0.5 rounded-full border border-solid border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 tabular-nums whitespace-nowrap shrink-0">
              Orders: {ledgerMetrics.orderCount} (₹{ledgerMetrics.totalValue.toLocaleString('en-IN')})
            </span>
            <span className="text-[12px] md:text-[11px] font-bold px-2 py-0.5 rounded-full border border-solid border-line bg-canvas text-muted tabular-nums whitespace-nowrap shrink-0">
              No Order: {ledgerMetrics.noOrders}
            </span>
            <span className="text-[12px] md:text-[11px] font-bold px-2 py-0.5 rounded-full border border-solid border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 tabular-nums whitespace-nowrap shrink-0">
              Callbacks: {ledgerMetrics.callbacks}
            </span>
            <span className="text-[12px] md:text-[11px] font-bold px-2 py-0.5 rounded-full border border-solid border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300 tabular-nums whitespace-nowrap shrink-0">
              Unreachable: {ledgerMetrics.unreachable}
            </span>
            <span className="text-[12px] md:text-[11px] font-bold px-2 py-0.5 rounded-full border border-solid border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300 tabular-nums whitespace-nowrap shrink-0">
              Conv: {ledgerMetrics.conversionRate}%
            </span>
          </div>
        )}

        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
          {viewMode === 'LEDGER' && (
            <button
              type="button"
              onClick={exportLedgerToExcel}
              disabled={exportingExcel || filteredLedger.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-[var(--spc-view-success-fill)] hover:opacity-95 border-0 rounded-lg text-white text-xs font-semibold shadow-xs whitespace-nowrap cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 transition"
              title="Export filtered call log ledger to Excel (.xlsx)"
            >
              {exportingExcel ? (
                <>
                  <RefreshCw size={12} className="animate-spin" />
                  <span>Exporting...</span>
                </>
              ) : (
                <>
                  <FileSpreadsheet size={12} />
                  <span>Export Excel</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => { if (onRefresh) onRefresh(); if (viewMode === 'LEDGER') void loadLedger(); }}
            disabled={loading || loadingLedger}
            className="px-2.5 py-1 bg-surface border border-solid border-line rounded-lg text-ink hover:border-accent/50 inline-flex items-center gap-1 text-xs font-semibold transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <RefreshCw size={12} className={(loading || loadingLedger) ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>

          <TableViewToggle
            view={viewMode === 'QUEUE' ? queueView : ledgerView}
            onChange={viewMode === 'QUEUE' ? setQueueView : setLedgerView}
            style={{ marginLeft: 0 }}
          />
        </div>
      </div>

      {/* VIEW MODE 1: CALLING QUEUE */}
      {viewMode === 'QUEUE' && (
        <>
          {/* Compact Search & Filters Bar (Search FIRST) */}
          <div className="crm-saas-card px-2.5 py-1.5 mb-2 flex justify-between items-center flex-wrap gap-1.5">
            <div className="flex items-center gap-1.5 flex-1 min-w-0 w-full sm:w-auto sm:min-w-[200px] sm:max-w-[320px]">
              <div className="relative w-full">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  placeholder="Search Code, Firm, Phone, District..."
                  className="w-full py-1 pr-6 pl-7 bg-canvas border border-solid border-line rounded-lg text-ink text-xs outline-none focus:border-accent transition"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="bg-transparent border-0 absolute right-1.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink cursor-pointer p-0.5 flex items-center justify-center"
                    title="Clear search"
                    aria-label="Clear search"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:flex sm:items-center gap-2 sm:gap-1.5 sm:flex-wrap w-full sm:w-auto">
              {/* Status Filter */}
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                className="w-full sm:w-auto px-2.5 py-1.5 sm:px-2 sm:py-1 bg-canvas border border-solid border-line rounded-lg text-ink text-[13px] sm:text-xs outline-none focus:border-accent transition"
              >
                <option value="DUE_TODAY">Due Today ({kpis.dueToday})</option>
                <option value="OVERDUE">Overdue ({kpis.overdue})</option>
                <option value="COMPLETED_TODAY">Completed ({kpis.completedToday})</option>
                <option value="ALL">All Network ({kpis.total})</option>
              </select>

              {/* Partner Tier */}
              <select
                value={tierFilter}
                onChange={e => setTierFilter(e.target.value)}
                className="w-full sm:w-auto px-2.5 py-1.5 sm:px-2 sm:py-1 bg-canvas border border-solid border-line rounded-lg text-ink text-[13px] sm:text-xs outline-none focus:border-accent transition"
              >
                <option value="ALL">All Tiers</option>
                <option value="Distributor">Distributor</option>
                <option value="Dealer">Dealer</option>
                <option value="Sub-Dealer">Sub-Dealer</option>
              </select>

              {/* State Filter */}
              <select
                value={stateFilter}
                onChange={e => handleStateChange(e.target.value)}
                className={`w-full sm:w-auto px-2.5 py-1.5 sm:px-2 sm:py-1 border border-solid rounded-lg text-ink text-[13px] sm:text-xs outline-none focus:border-accent transition ${
                  stateFilter !== 'ALL' ? 'bg-sky-500/12 border-accent font-semibold' : 'bg-canvas border-line font-normal'
                }`}
              >
                <option value="ALL">All States ({availableStates.length})</option>
                {availableStates.map(st => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>

              {/* District Filter (Dependent on State) */}
              <select
                value={districtFilter}
                onChange={e => setDistrictFilter(e.target.value)}
                className={`w-full sm:w-auto px-2.5 py-1.5 sm:px-2 sm:py-1 border border-solid rounded-lg text-ink text-[13px] sm:text-xs outline-none focus:border-accent transition ${
                  districtFilter !== 'ALL' ? 'bg-sky-500/12 border-accent font-semibold' : 'bg-canvas border-line font-normal'
                }`}
              >
                <option value="ALL">
                  {stateFilter === 'ALL' ? `All Districts (${availableDistricts.length})` : `All in ${stateFilter} (${availableDistricts.length})`}
                </option>
                {availableDistricts.map(dt => (
                  <option key={dt} value={dt}>{dt}</option>
                ))}
              </select>

              {/* Billing Type Filter */}
              <select
                value={billingTypeFilter}
                onChange={e => setBillingTypeFilter(e.target.value)}
                className={`w-full sm:w-auto px-2.5 py-1.5 sm:px-2 sm:py-1 border border-solid rounded-lg text-ink text-[13px] sm:text-xs outline-none focus:border-accent transition ${
                  billingTypeFilter !== 'ALL' ? 'bg-sky-500/12 border-accent font-semibold' : 'bg-canvas border-line font-normal'
                }`}
              >
                <option value="ALL">All Billing Types</option>
                <option value="DIRECT_COMPANY_BILLING">Direct Company Billing</option>
                <option value="DEALER_BILLED">Dealer Billed</option>
                <option value="DISTRIBUTOR_BILLED">Distributor Billed</option>
              </select>

              {/* Reset Filters Button */}
              {isAnyFilterActive && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="w-fit sm:w-auto inline-flex items-center gap-1 px-2.5 py-1.5 sm:px-2 sm:py-1 rounded-lg border border-solid border-line bg-canvas hover:bg-raised text-muted hover:text-ink text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                  title="Reset all filters to default"
                >
                  <RefreshCw size={11} /> Reset
                </button>
              )}
            </div>
          </div>

          {/* Table with Resizable Columns and Sticky Header */}
          <div className="crm-saas-card overflow-hidden w-full flex flex-col">
            <WorkspaceDataTable id="daily_queue_table_widths_v3" label="Order desk queue" view={queueView}
              columns={[
                ['code_tier', 'Code & Tier', 145],
                ['firm_contact', 'Firm & Contact', 210],
                ['location', 'Location', 120],
                ['frequency', 'Frequency', 105],
                ['due_status', 'Schedule Due', 145],
                ['last_interaction', 'Last Call & Emp', 155],
                ['actions', 'Actions', 165]
              ]}>
                <tbody>
                  {filteredQueue.length === 0 ? (
                    <tr>
                      <td colSpan="7" className="p-12 text-center text-muted">
                        <div className="text-[0.92rem] font-semibold text-ink mb-1.5">
                          No partners in queue matching the current filter.
                        </div>
                        {searchTerm && statusFilter !== 'ALL' && (
                          <div className="mt-2.5">
                            <button
                              type="button"
                              onClick={() => setStatusFilter('ALL')}
                              className="px-3.5 py-2 bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] border-0 rounded-md text-[0.82rem] font-semibold cursor-pointer inline-flex items-center gap-1.5 hover:opacity-95 transition tabular-nums"
                            >
                              <Search size={13} /> Search "{searchTerm}" in All Network Partners ({kpis.total})
                            </button>
                          </div>
                        )}
                        {isAnyFilterActive && (
                          <div className="mt-2">
                            <button
                              type="button"
                              onClick={handleResetFilters}
                              className="px-3 py-1.5 bg-canvas hover:bg-raised text-muted hover:text-ink border border-solid border-line rounded-md text-[0.78rem] font-medium cursor-pointer transition-colors"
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
                      const contactEntries = buildPartyContactEntries(p);
                      const isOverdue = item.next_due_date < todayStr;
                      const isDueToday = item.next_due_date === todayStr;
                      const latestCall = item.latestCall;
                      const opStatus = resolvePartnerOperationalStatus(p);

                      return (
                        <tr key={item.party_id} className="border-0 border-b border-solid border-line hover:bg-raised/50 transition-colors">
                          <td className="px-3 py-2">
                            <div className="md:hidden mb-0.5">
                              <MobileCopyId
                                value={p?.distributor_code || p?.dealer_code || p?.party_universal_code}
                                className={p?.party_type === 'Distributor' ? 'text-sky-600 dark:text-sky-400' : 'text-emerald-600 dark:text-emerald-400'}
                              />
                            </div>
                            <div className={`hidden md:block font-extrabold text-[0.84rem] tabular-nums ${p?.party_type === 'Distributor' ? 'text-sky-600 dark:text-sky-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                              {p?.distributor_code || p?.dealer_code || p?.party_universal_code}
                            </div>
                            <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                              <span className={`inline-block text-[0.68rem] font-bold px-1.5 py-0.5 rounded ${
                                p?.party_type === 'Distributor'
                                  ? 'bg-sky-500/12 text-sky-600 dark:text-sky-400'
                                  : 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                              }`}>
                                {p?.party_type || 'Partner'}
                              </span>
                              <span
                                style={{
                                  background: `color-mix(in srgb, ${opStatus.color} 13%, var(--spc-view-surface))`,
                                  color: `color-mix(in srgb, ${opStatus.color} 30%, var(--spc-view-text))`,
                                  borderColor: opStatus.border
                                }}
                                className="inline-flex items-center gap-0.5 text-[0.68rem] font-extrabold px-1.5 py-0.5 rounded border border-solid"
                                title={`S08 Operational Status: ${opStatus.label}${opStatus.substage ? ' (' + opStatus.substage + ')' : ''}`}
                              >
                                {opStatus.label}
                              </span>
                            </div>
                          </td>

                          <td className="px-3 py-2">
                            <div className="font-bold text-ink text-[0.84rem] leading-tight mb-1">
                              {p?.firm_name}
                            </div>
                            <div className="flex flex-col gap-1">
                              {contactEntries.length === 0 ? (
                                <span className="text-[0.72rem] text-muted">{p?.owner_name || p?.contact_person_name_1 || 'Principal'}</span>
                              ) : (
                                contactEntries.map(entry => (
                                  <div key={entry.tag} className="text-[0.72rem] text-muted flex items-center gap-1 flex-wrap leading-snug tabular-nums">
                                    <span
                                      style={{ background: `${entry.color}20`, color: entry.color, borderColor: `${entry.color}40` }}
                                      className="text-[0.62rem] font-extrabold px-1 py-0.5 rounded border border-solid shrink-0 leading-none"
                                    >
                                      {entry.tag}
                                    </span>
                                    <span className="font-semibold text-ink">{entry.name}</span>
                                    {entry.phones.map(num => (
                                      <MaskedPhoneDisplay key={`${entry.tag}-${num}`} phone={num} size="sm" />
                                    ))}
                                  </div>
                                ))
                              )}
                            </div>
                          </td>

                          <td className="px-3 py-2 text-[0.8rem]">
                            <div className="font-semibold text-ink">{p?.district_name || 'District'}</div>
                            <div className="text-muted text-[0.74rem]">{p?.state_name || 'State'}</div>
                          </td>

                          <td className="px-3 py-2 text-[0.78rem]">
                            <div className="font-bold text-sky-600 dark:text-sky-400">
                              {item.frequency_type}
                            </div>
                            {item.preferred_time_slot && item.preferred_time_slot !== 'ANYTIME' && (
                              <div className="text-muted text-[0.7rem] mt-0.5 tabular-nums">
                                Slot: {item.preferred_time_slot}
                              </div>
                            )}
                          </td>

                          <td className="px-3 py-2">
                            {isOverdue ? (
                              <span className="inline-block text-[0.7rem] font-extrabold px-2 py-0.5 rounded bg-red-500/12 text-red-600 dark:text-red-400 tabular-nums">
                                Overdue ({item.next_due_date})
                              </span>
                            ) : isDueToday ? (
                              <span className="inline-block text-[0.7rem] font-extrabold px-2 py-0.5 rounded bg-sky-500/12 text-sky-600 dark:text-sky-400 tabular-nums">
                                Due Today ({item.next_due_date})
                              </span>
                            ) : (
                              <span className="text-[0.76rem] text-muted tabular-nums">
                                Upcoming: {item.next_due_date}
                              </span>
                            )}
                          </td>

                          {/* Last Interaction & Caller Column */}
                          <td className="px-3 py-2 text-[0.78rem]">
                            {latestCall ? (
                              <div>
                                <div className="flex items-center gap-1 mb-0.5 flex-wrap">
                                  {latestCall.call_status === 'ORDER_PLACED' && (
                                    <span className="text-[0.68rem] font-extrabold px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-solid border-emerald-500/30">
                                      Order Placed
                                    </span>
                                  )}
                                  {latestCall.call_status === 'NO_ORDER' && (
                                    <span className="text-[0.68rem] font-extrabold px-1.5 py-0.5 rounded bg-raised text-muted border border-solid border-line">
                                      Stock Full / No Order
                                    </span>
                                  )}
                                  {latestCall.call_status === 'RESCHEDULED' && (
                                    <span className="text-[0.68rem] font-extrabold px-1.5 py-0.5 rounded bg-amber-500/12 text-amber-600 dark:text-amber-400 border border-solid border-amber-500/30">
                                      Callback Later
                                    </span>
                                  )}
                                  {latestCall.call_status === 'UNREACHABLE' && (
                                    <span className="text-[0.68rem] font-extrabold px-1.5 py-0.5 rounded bg-red-500/12 text-red-600 dark:text-red-400 border border-solid border-red-500/30">
                                      Ringing / Unreachable
                                    </span>
                                  )}
                                  {latestCall.generated_order_no && (
                                    <span className="text-[0.68rem] font-bold text-sky-600 dark:text-sky-400 tabular-nums">
                                      #{latestCall.generated_order_no}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1 text-muted text-[0.71rem] tabular-nums flex-wrap">
                                  <span className="font-semibold text-ink">
                                    {latestCall.assigned_caller_name || 'Agent'}
                                  </span>
                                  <span>•</span>
                                  <span>{formatISTDateTime(latestCall.created_at)}</span>
                                </div>
                                {latestCall.notes && (
                                  <div className="text-[0.7rem] text-muted mt-0.5 truncate max-w-[140px]" title={latestCall.notes}>
                                    {latestCall.notes}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="text-muted text-[0.74rem] italic">
                                — Never Contacted —
                              </div>
                            )}
                          </td>

                          {/* Dial & Actions Column */}
                          <td className="px-2.5 py-2 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => openCallModal(item, 'ORDER_PLACED')}
                                disabled={loadingProducts}
                                className="px-2.5 py-1 bg-[var(--spc-view-success-fill)] hover:opacity-95 border-0 text-white rounded-md text-xs font-bold cursor-pointer inline-flex items-center gap-1 whitespace-nowrap shrink-0 disabled:opacity-60 disabled:cursor-not-allowed transition"
                              >
                                <Package size={12} />
                                Order Punch
                              </button>

                              <button
                                type="button"
                                onClick={() => openHistoryDrawer(item)}
                                className="px-2 py-1 bg-canvas hover:bg-raised border border-solid border-line text-ink rounded-md text-xs font-bold cursor-pointer inline-flex items-center gap-1 tabular-nums shrink-0 whitespace-nowrap transition-colors"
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
            </WorkspaceDataTable>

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
          {/* Compact Ledger Search & Filter Bar (Search FIRST; Export, Refresh & ViewToggle live in Bar 2) */}
          <div className="crm-saas-card px-2.5 py-1.5 mb-2 flex justify-between items-center flex-wrap gap-2">
            <div className="flex items-center gap-2 flex-1 min-w-0 w-full sm:w-auto sm:min-w-[200px] sm:max-w-[380px]">
              <div className="relative w-full">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                <input
                  type="text"
                  value={ledgerSearch}
                  onChange={e => { setLedgerSearch(e.target.value); setLedgerPage(1); }}
                  placeholder="Filter by Partner, Calling Employee, Order #..."
                  className="w-full py-1 pr-6 pl-7 bg-canvas border border-solid border-line rounded-lg text-ink text-xs outline-none focus:border-accent transition"
                />
                {ledgerSearch && (
                  <button
                    type="button"
                    onClick={() => { setLedgerSearch(''); setLedgerPage(1); }}
                    className="bg-transparent border-0 absolute right-1.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink cursor-pointer p-0.5 flex items-center justify-center"
                    title="Clear search"
                    aria-label="Clear search"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-1.5 sm:flex-wrap w-full sm:w-auto">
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
                className="w-full sm:w-auto px-2.5 py-1.5 sm:px-2 sm:py-1 bg-canvas border border-solid border-line rounded-lg text-ink text-[13px] sm:text-xs outline-none focus:border-accent transition"
              >
                <option value="ALL">All Outcomes ({todayLedger.length})</option>
                <option value="ORDER_PLACED">Order Placed ({ledgerMetrics.orderCount})</option>
                <option value="NO_ORDER">Stock Full / No Order ({ledgerMetrics.noOrders})</option>
                <option value="RESCHEDULED">Callback Later ({ledgerMetrics.callbacks})</option>
                <option value="UNREACHABLE">Ringing / Unreachable ({ledgerMetrics.unreachable})</option>
              </select>
            </div>
          </div>

          {/* Ledger Table with Sticky Header */}
          <div className="crm-saas-card overflow-hidden w-full flex flex-col">
            <WorkspaceDataTable id="daily_ledger_table_widths_v1" label="Call ledger" view={ledgerView}
              columns={[
                ['call_time', 'Call Time (IST)', 180],
                ['partner', 'Channel Partner', 250],
                ['caller', 'Calling Emp', 160],
                ['outcome', 'Call Outcome', 180],
                ['details', 'Details / Order Punch', 240],
                ['notes', 'Conversation Notes', 260]
              ]}>
                <tbody>
                  {filteredLedger.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="p-12 text-center text-muted">
                        {loadingLedger ? 'Loading call records...' : 'No calls recorded matching current filter and date range.'}
                      </td>
                    </tr>
                  ) : (
                    paginatedLedger.map(log => {
                      const p = log.party;
                      return (
                        <tr key={log.id} className="border-0 border-b border-solid border-line hover:bg-raised/50 transition-colors">
                          <td className="px-3 py-2 whitespace-nowrap font-semibold text-muted text-[0.78rem] tabular-nums">
                            🕒 {formatISTDateTime(log.created_at)}
                          </td>

                          <td className="px-3 py-2">
                            <div className="font-bold text-ink text-[0.84rem]">
                              {p?.firm_name || 'Partner ID: ' + log.party_id.slice(0, 8)}
                            </div>
                            <div className="text-[0.72rem] text-muted">
                              {p?.owner_name} • {p?.district_name}
                            </div>
                            {(() => {
                              const ledgerContacts = buildPartyContactEntries(p);
                              if (ledgerContacts.length === 0) return null;
                              return (
                                <div className="flex flex-col gap-0.5 mt-1">
                                  {ledgerContacts.map(entry => (
                                    <div key={entry.tag} className="text-[0.68rem] text-muted flex items-center gap-1 flex-wrap tabular-nums">
                                      <span
                                        style={{ background: `${entry.color}20`, color: entry.color, borderColor: `${entry.color}40` }}
                                        className="text-[0.6rem] font-extrabold px-1 py-0.5 rounded border border-solid shrink-0 leading-none"
                                      >
                                        {entry.tag}
                                      </span>
                                      {entry.phones.map(num => (
                                        <MaskedPhoneDisplay key={`${entry.tag}-${num}`} phone={num} size="sm" />
                                      ))}
                                    </div>
                                  ))}
                                </div>
                              );
                            })()}
                          </td>

                          <td className="px-3 py-2">
                            <div className="inline-flex items-center gap-1.5 font-bold text-ink text-[0.8rem]">
                              <User size={13} className="text-sky-600 dark:text-sky-400 shrink-0" />
                              {log.assigned_caller_name || 'Agent'}
                            </div>
                          </td>

                          <td className="px-3 py-2">
                            {log.call_status === 'ORDER_PLACED' && (
                              <span className="text-[0.7rem] font-extrabold px-2 py-0.5 rounded bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-solid border-emerald-500/30">
                                📦 Order Placed
                              </span>
                            )}
                            {log.call_status === 'NO_ORDER' && (
                              <span className="text-[0.7rem] font-extrabold px-2 py-0.5 rounded bg-raised text-muted border border-solid border-line">
                                ❌ Stock Full / No Order
                              </span>
                            )}
                            {log.call_status === 'RESCHEDULED' && (
                              <span className="text-[0.7rem] font-extrabold px-2 py-0.5 rounded bg-amber-500/12 text-amber-600 dark:text-amber-400 border border-solid border-amber-500/30">
                                ⏰ Callback Later
                              </span>
                            )}
                            {log.call_status === 'UNREACHABLE' && (
                              <span className="text-[0.7rem] font-extrabold px-2 py-0.5 rounded bg-red-500/12 text-red-600 dark:text-red-400 border border-solid border-red-500/30">
                                📵 Ringing / Unreachable
                              </span>
                            )}
                          </td>

                          <td className="px-3 py-2 text-[0.78rem]">
                            {log.is_order_placed ? (
                              <div>
                                <MobileCopyId value={log.generated_order_no} prefix="#" className="md:hidden text-sky-600 dark:text-sky-400" />
                                <span className="hidden md:inline font-extrabold text-sky-600 dark:text-sky-400 tabular-nums">#{log.generated_order_no}</span>
                                {Array.isArray(log.order_line_items) && log.order_line_items.length > 0 && (
                                  <div className="text-[0.72rem] text-muted mt-0.5 tabular-nums">
                                    {log.order_line_items.map(it => `${it.product} (x${it.qty})`).join(', ')}
                                  </div>
                                )}
                              </div>
                            ) : log.no_order_reason ? (
                              <div className="text-muted">
                                {log.no_order_reason}
                              </div>
                            ) : log.rescheduled_time ? (
                              <div className="text-amber-600 dark:text-amber-400 font-semibold tabular-nums">
                                Callback at: {formatRescheduledDisplay(log.rescheduled_time)}
                              </div>
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </td>

                          <td className="px-3 py-2 text-[0.78rem] text-muted">
                            {log.notes || '—'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
            </WorkspaceDataTable>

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
        <div className="crm-saas-modal-backdrop z-[9999]">
          <div className="crm-saas-modal w-[95vw] max-w-[960px] max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-5 border-0 border-b border-solid border-line flex justify-between items-center bg-gradient-to-br from-emerald-500/12 to-transparent">
              <div>
                <h3 className="m-0 text-[1.15rem] font-extrabold text-ink">
                  Record Order Follow-up Call
                </h3>
                <div className="text-[0.78rem] text-muted mt-1 flex items-center gap-2 flex-wrap tabular-nums">
                  <span>{selectedParty.party?.firm_name} • {selectedParty.party?.owner_name || selectedParty.party?.contact_person_name_1 || 'Principal'}</span>
                  {extractAllPartyPhones(selectedParty.party).map(num => (
                    <MaskedPhoneDisplay key={`modal-${num}`} phone={num} size="sm" />
                  ))}
                  {selectedParty.party?.our_company && (
                    <span className="text-[0.7rem] font-bold px-1.5 py-0.5 rounded bg-sky-500/12 text-sky-600 dark:text-sky-400 border border-solid border-sky-500/30">
                      Branch: {selectedParty.party?.our_company}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedParty(null)}
                className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer text-[1.2rem] p-1 rounded-lg hover:bg-raised transition-colors"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmitCall} className="p-6 overflow-y-auto">
              {/* Caller Identity Bar */}
              <div className="flex items-center justify-between px-3.5 py-2 bg-sky-500/10 border border-solid border-sky-500/25 rounded-lg mb-5 text-[0.78rem]">
                <span className="text-muted">Calling Executive:</span>
                <span className="font-bold text-sky-600 dark:text-sky-400 flex items-center gap-1.5">
                  <User size={13} /> {userName || 'Admin'}
                </span>
              </div>

              {/* Outcome Selector */}
              <div className="mb-5">
                <label className="block text-[0.82rem] font-bold text-muted mb-1.5">
                  Call Outcome / Disposition *
                </label>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(175px,1fr))] gap-2.5">
                  {[
                    { id: 'ORDER_PLACED', label: '📦 Order Placed', activeCls: 'border-2 border-emerald-500 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300' },
                    { id: 'NO_ORDER', label: '❌ Stock Full / No Order', activeCls: 'border-2 border-slate-400 bg-slate-500/12 text-ink' },
                    { id: 'RESCHEDULED', label: '⏰ Callback Later', activeCls: 'border-2 border-amber-500 bg-amber-500/12 text-amber-700 dark:text-amber-300' },
                    { id: 'UNREACHABLE', label: '📵 Ringing / Unreachable', activeCls: 'border-2 border-red-500 bg-red-500/12 text-red-700 dark:text-red-300' }
                  ].map(opt => {
                    const isSelected = callOutcome === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setCallOutcome(opt.id)}
                        className={`px-3 py-2.5 rounded-lg border-solid font-bold text-[0.8rem] cursor-pointer text-center transition ${
                          isSelected
                            ? opt.activeCls
                            : 'border border-line bg-canvas hover:bg-raised text-muted hover:text-ink'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* DISPOSITION 1: ORDER PLACED */}
              {callOutcome === 'ORDER_PLACED' && (
                <div className="bg-emerald-500/10 border border-solid border-emerald-500/30 rounded-[10px] p-4 mb-5">
                  <div className="flex justify-between items-center mb-3.5 flex-wrap gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="text-[0.88rem] font-extrabold text-emerald-600 dark:text-emerald-400 tracking-wide">
                        PUNCH SALES ORDER ITEMS
                      </div>
                      {availableProducts.length > 0 ? (
                        <span className="inline-flex items-center gap-1 text-[0.7rem] font-bold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-solid border-emerald-500/30 tabular-nums">
                          <Sparkles size={12} /> Auto-synced with Settings ({availableProducts.length} Products{selectedParty?.party?.our_company ? ` • ${selectedParty.party.our_company}` : ''})
                        </span>
                      ) : (
                        <span className="text-[0.7rem] text-muted">
                          (Default Catalog)
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleAddItem}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 border border-solid border-emerald-500/40 text-emerald-700 dark:text-emerald-300 rounded-md text-[0.78rem] font-bold cursor-pointer transition"
                    >
                      <Plus size={14} /> Add Line Item
                    </button>
                  </div>

                  {/* Column Headers */}
                  <div className="grid grid-cols-[minmax(280px,1fr)_90px_125px_120px_36px] gap-2.5 px-1.5 pb-1.5 text-[0.72rem] font-bold text-muted uppercase tracking-wide">
                    <div>Product / Model (Search by name or SKU)</div>
                    <div className="text-center">Qty</div>
                    <div className="text-right">Rate (₹)</div>
                    <div className="text-right">Subtotal</div>
                    <div />
                  </div>

                  {/* Order Line Items */}
                  <div className="flex flex-col gap-2.5">
                    {orderItems.map((item, idx) => {
                      const itemSubtotal = (Number(item.qty) || 0) * (Number(item.rate) || 0);
                      return (
                        <div
                          key={idx}
                          className="grid grid-cols-[minmax(280px,1fr)_90px_125px_120px_36px] gap-2.5 items-center"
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
                            className="px-2.5 py-2 bg-canvas border border-solid border-line rounded-lg text-ink text-[0.82rem] font-semibold text-center box-border w-full tabular-nums outline-none focus:border-accent transition"
                          />

                          <input
                            type="number"
                            min="0"
                            placeholder="Rate ₹"
                            value={item.rate}
                            onChange={e => handleItemChange(idx, 'rate', e.target.value)}
                            className="px-2.5 py-2 bg-canvas border border-solid border-line rounded-lg text-ink text-[0.82rem] font-semibold text-right box-border w-full tabular-nums outline-none focus:border-accent transition"
                          />

                          <div className="px-2.5 py-2 text-[0.82rem] font-bold text-emerald-600 dark:text-emerald-400 text-right bg-emerald-500/12 rounded-lg border border-solid border-emerald-500/30 tabular-nums">
                            ₹{itemSubtotal.toLocaleString('en-IN')}
                          </div>

                          {orderItems.length > 1 ? (
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(idx)}
                              title="Remove item"
                              className="bg-red-500/12 hover:bg-red-500/20 border border-solid border-red-500/30 text-red-600 dark:text-red-400 cursor-pointer rounded-md p-2 flex items-center justify-center transition-colors"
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
                  <div className="mt-3.5 px-4 py-2.5 bg-emerald-500/12 border border-solid border-emerald-500/30 rounded-lg flex justify-between items-center flex-wrap gap-2">
                    <div className="flex gap-5 text-[0.8rem] text-muted tabular-nums">
                      <span>Total Lines: <strong className="text-ink">{orderItems.length}</strong></span>
                      <span>Total Units: <strong className="text-ink">{orderTotalQuantity}</strong></span>
                    </div>
                    <div className="text-[0.92rem] font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      Order Estimated Total: ₹{orderTotalAmount.toLocaleString('en-IN')}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                    <div>
                      <label className="block text-[0.76rem] text-muted mb-1">
                        Billing Mode
                      </label>
                      <select
                        value={billingRoute}
                        onChange={e => setBillingRoute(e.target.value)}
                        className="w-full p-2 bg-canvas border border-solid border-line rounded-md text-ink text-[0.8rem] outline-none focus:border-accent transition"
                      >
                        <option value="DIRECT_COMPANY_BILLING">🏢 Direct Company Billing</option>
                        <option value="DISTRIBUTOR_BILLED">👑 Distributor Billed</option>
                        <option value="DEALER_BILLED">🏬 Dealer Billed</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[0.76rem] text-muted mb-1">
                        Preferred Dispatch Date
                      </label>
                      <input
                        type="date"
                        min={todayStr}
                        value={preferredDispatchDate}
                        onChange={e => setPreferredDispatchDate(e.target.value)}
                        className="w-full p-2 bg-canvas border border-solid border-line rounded-md text-ink text-[0.8rem] tabular-nums outline-none focus:border-accent transition"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* DISPOSITION 2: STOCK FULL / NO ORDER */}
              {callOutcome === 'NO_ORDER' && (
                <div className="bg-raised border border-solid border-line rounded-[10px] p-4 mb-5">
                  <div className="mb-3.5">
                    <label className="block text-[0.78rem] font-bold text-muted mb-1.5">
                      Specific Reason for No Order *
                    </label>
                    <select
                      value={noOrderReason}
                      onChange={e => setNoOrderReason(e.target.value)}
                      className="w-full px-3 py-2.5 bg-canvas border border-solid border-line rounded-lg text-ink text-[0.85rem] outline-none focus:border-accent transition"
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
                    <label className="block text-[0.76rem] text-muted mb-1">
                      Estimated Next Requirement Date (Optional)
                    </label>
                    <input
                      type="date"
                      min={todayStr}
                      value={nextRequirementDate}
                      onChange={e => setNextRequirementDate(e.target.value)}
                      className="w-full p-2 bg-canvas border border-solid border-line rounded-md text-ink text-[0.8rem] tabular-nums outline-none focus:border-accent transition"
                    />
                  </div>
                </div>
              )}

              {/* DISPOSITION 3: CALLBACK LATER */}
              {callOutcome === 'RESCHEDULED' && (
                <div className="bg-amber-500/10 border border-solid border-amber-500/30 rounded-[10px] p-4 mb-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[0.78rem] font-bold text-muted mb-1.5">
                        Callback Date *
                      </label>
                      <input
                        type="date"
                        required
                        min={todayStr}
                        value={rescheduleDate}
                        onChange={e => setRescheduleDate(e.target.value)}
                        className="w-full p-2 bg-canvas border border-solid border-line rounded-md text-ink text-[0.82rem] tabular-nums outline-none focus:border-accent transition"
                      />
                    </div>

                    <div>
                      <label className="block text-[0.78rem] font-bold text-muted mb-1.5">
                        Target Time Slot
                      </label>
                      <select
                        value={rescheduleTimeSlot}
                        onChange={e => setRescheduleTimeSlot(e.target.value)}
                        className="w-full p-2 bg-canvas border border-solid border-line rounded-md text-ink text-[0.82rem] outline-none focus:border-accent transition"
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
                <div className="bg-red-500/10 border border-solid border-red-500/30 rounded-[10px] p-4 mb-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[0.78rem] font-bold text-muted mb-1.5">
                        Attempt Status *
                      </label>
                      <select
                        value={unreachableSubReason}
                        onChange={e => setUnreachableSubReason(e.target.value)}
                        className="w-full p-2 bg-canvas border border-solid border-line rounded-md text-ink text-[0.82rem] outline-none focus:border-accent transition"
                      >
                        <option value="RINGING_NO_ANSWER">📳 Ringing but Not Answering</option>
                        <option value="SWITCHED_OFF">📴 Switched Off / Out of Coverage</option>
                        <option value="BUSY">📞 Line Busy / Call Waiting</option>
                        <option value="WRONG_NUMBER">🚫 Invalid / Wrong Number</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[0.78rem] font-bold text-muted mb-1.5">
                        Auto-Retry Strategy
                      </label>
                      <select
                        value={unreachableRetryOption}
                        onChange={e => setUnreachableRetryOption(e.target.value)}
                        className="w-full p-2 bg-canvas border border-solid border-line rounded-md text-ink text-[0.82rem] outline-none focus:border-accent transition"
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
              <div className="mb-5">
                <label className="block text-[0.82rem] font-semibold text-muted mb-1.5">
                  Conversation Notes &amp; Observations
                </label>
                <textarea
                  rows="2"
                  value={callNotes}
                  onChange={e => setCallNotes(e.target.value)}
                  placeholder="Notes from customer call..."
                  className="w-full px-3 py-2.5 bg-canvas border border-solid border-line rounded-lg text-ink text-[0.88rem] outline-none focus:border-accent transition resize-y"
                />
              </div>

              {feedbackSuccess && (
                <div className="px-4 py-2.5 bg-emerald-500/12 border border-solid border-emerald-500/30 text-emerald-600 dark:text-emerald-400 rounded-lg mb-4 text-[0.84rem] font-medium">
                  {feedbackSuccess}
                </div>
              )}

              <div className="flex justify-between items-center pt-3.5 border-0 border-t border-solid border-line mt-4 flex-wrap gap-3">
                <div>
                  {callOutcome === 'ORDER_PLACED' && orderTotalAmount > 0 && (
                    <div className="text-[0.84rem] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      Booking: {orderTotalQuantity} Units • ₹{orderTotalAmount.toLocaleString('en-IN')}
                    </div>
                  )}
                </div>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedParty(null)}
                    className="px-5 py-2.5 bg-transparent hover:bg-raised border border-solid border-line text-muted hover:text-ink rounded-lg cursor-pointer text-[0.84rem] font-semibold transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className={`px-6 py-2.5 border-0 text-white font-bold rounded-lg text-[0.86rem] cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 hover:opacity-95 transition ${
                      callOutcome === 'ORDER_PLACED'
                        ? 'bg-[var(--spc-view-success-fill)] shadow-[0_4px_12px_rgba(16,185,129,0.25)]'
                        : 'bg-[var(--channel-action-fill)] shadow-[0_4px_12px_rgba(37,99,235,0.25)]'
                    }`}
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
        <div className="fixed inset-0 bg-black/65 backdrop-blur-[3px] flex justify-end z-[9999]">
          <div className="bg-surface border-0 border-l border-solid border-line w-full max-w-[520px] h-full flex flex-col shadow-[-10px_0_30px_rgba(0,0,0,0.5)]">
            {/* Drawer Header */}
            <div className="px-6 py-5 border-0 border-b border-solid border-line flex justify-between items-center bg-canvas/50">
              <div>
                <div className="flex items-center gap-2">
                  <History size={16} className="text-sky-600 dark:text-sky-400 shrink-0" />
                  <h3 className="m-0 text-[1.1rem] font-extrabold text-ink">
                    Call Audit History
                  </h3>
                </div>
                <div className="text-[0.78rem] text-muted mt-1 tabular-nums">
                  {historyParty.party?.firm_name} ({historyParty.party?.distributor_code || historyParty.party?.dealer_code || historyParty.party?.party_universal_code})
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHistoryParty(null)}
                className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer text-[1.25rem] p-1 rounded-lg hover:bg-raised transition-colors"
              >
                ✕
              </button>
            </div>

            {/* Drawer Body - Timeline */}
            <div className="p-6 overflow-y-auto flex-1">
              {loadingHistory ? (
                <div className="text-center p-12 text-muted">
                  <RefreshCw size={24} className="animate-spin mx-auto mb-3" />
                  <div>Loading complete call history...</div>
                </div>
              ) : historyLogs.length === 0 ? (
                <div className="text-center p-12 text-muted">
                  <PhoneOff size={32} className="mx-auto mb-3 opacity-40" />
                  <div className="font-semibold text-ink">No prior calls logged yet for this partner.</div>
                  <div className="text-[0.78rem] mt-1.5">
                    Click &ldquo;Call&rdquo; in the queue to record the first conversation.
                  </div>
                </div>
              ) : (
                <div className="relative pl-6 border-0 border-l-2 border-solid border-line">
                  {historyLogs.map(log => {
                    const isOrder = log.is_order_placed;
                    return (
                      <div key={log.id} className="relative mb-7">
                        {/* Timeline Node Dot */}
                        <div className={`absolute -left-[31px] top-0.5 w-3.5 h-3.5 rounded-full border-[3px] border-solid border-surface ${
                          isOrder
                            ? 'bg-emerald-500'
                            : log.call_status === 'RESCHEDULED'
                            ? 'bg-amber-500'
                            : log.call_status === 'UNREACHABLE'
                            ? 'bg-red-500'
                            : 'bg-raised'
                        }`} />

                        {/* Timeline Card */}
                        <div className="bg-canvas border border-solid border-line rounded-[10px] px-4 py-3.5">
                          <div className="flex justify-between items-center mb-1.5 flex-wrap gap-1.5">
                            <div className="flex items-center gap-1.5">
                              {log.call_status === 'ORDER_PLACED' && (
                                <span className="text-[0.72rem] font-extrabold px-2 py-0.5 rounded bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                                  📦 Order Placed
                                </span>
                              )}
                              {log.call_status === 'NO_ORDER' && (
                                <span className="text-[0.72rem] font-extrabold px-2 py-0.5 rounded bg-raised text-muted">
                                  ❌ Stock Full / No Order
                                </span>
                              )}
                              {log.call_status === 'RESCHEDULED' && (
                                <span className="text-[0.72rem] font-extrabold px-2 py-0.5 rounded bg-amber-500/12 text-amber-600 dark:text-amber-400">
                                  ⏰ Callback Later
                                </span>
                              )}
                              {log.call_status === 'UNREACHABLE' && (
                                <span className="text-[0.72rem] font-extrabold px-2 py-0.5 rounded bg-red-500/12 text-red-600 dark:text-red-400">
                                  📵 Ringing / Unreachable
                                </span>
                              )}
                              {log.generated_order_no && (
                                <span className="text-[0.72rem] font-extrabold text-sky-600 dark:text-sky-400 tabular-nums">
                                  #{log.generated_order_no}
                                </span>
                              )}
                            </div>

                            <span className="text-[0.72rem] text-muted tabular-nums">
                              🕒 {formatISTDateTime(log.created_at)}
                            </span>
                          </div>

                          <div className="text-[0.75rem] text-muted mb-1.5 flex items-center gap-1.5">
                            <User size={12} className="text-sky-600 dark:text-sky-400 shrink-0" />
                            <span>Caller: <strong className="text-ink">{log.assigned_caller_name || 'Staff'}</strong></span>
                          </div>

                          {/* Order Details or Specific Reason */}
                          {isOrder && Array.isArray(log.order_line_items) && log.order_line_items.length > 0 && (
                            <div className="bg-emerald-500/10 border border-solid border-emerald-500/25 rounded-md px-3 py-2 text-[0.76rem] mb-1.5">
                              <div className="font-bold text-emerald-600 dark:text-emerald-400 mb-1">Items Booked:</div>
                              {log.order_line_items.map((it, idx) => (
                                <div key={idx} className="flex justify-between text-ink tabular-nums">
                                  <span>• {it.product}</span>
                                  <span>x{it.qty} {it.rate ? `(@ ₹${Number(it.rate).toLocaleString('en-IN')})` : ''}</span>
                                </div>
                              ))}
                            </div>
                          )}

                          {log.no_order_reason && (
                            <div className="text-[0.76rem] text-muted mb-1.5">
                              <strong className="text-ink">Reason:</strong> {log.no_order_reason}
                            </div>
                          )}

                          {log.rescheduled_time && (
                            <div className="text-[0.76rem] text-amber-600 dark:text-amber-400 mb-1.5 tabular-nums">
                              <strong>Callback Time:</strong> {formatRescheduledDisplay(log.rescheduled_time)}
                            </div>
                          )}

                          {log.notes && (
                            <div className="text-[0.76rem] text-muted bg-surface px-2.5 py-1.5 rounded-md">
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
