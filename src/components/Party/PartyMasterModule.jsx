'use client';

import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import MobileCopyId from '@/components/common/MobileCopyId';
import UniversalFilterBar, { UFB_SELECT_CLASS, UFB_BTN_CLASS } from '@/components/common/UniversalFilterBar';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createClient } from '@/utils/supabase/client';
import {
  Building2, Users, Plus, Eye, RefreshCw, X, MapPin, Phone, Mail,
  CheckCircle2, AlertTriangle, ShieldCheck, ArrowRight, ArrowRightLeft,
  DollarSign, Calendar, ChevronLeft, ChevronRight, Search, Filter, Clock, Star,
  MessageSquare, Truck, Package, Shield, ExternalLink, ThumbsUp,
  AlertCircle, FileText, Check, Lock, ChevronDown, CheckSquare, Sparkles,
  UserCheck, Layers, GitFork, UserPlus, Tag, Download, RotateCcw, Trash2,
  Crown, Store, ShoppingCart
} from 'lucide-react';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';
import {
  getPartyList,
  createPartyMaster,
  updatePartyStep,
  saveProductAuthorizations,
  saveTerritoryAllocation,
  saveTeamAssignments,
  activatePartner,
  getParty360Details,
  getOrderFollowups,
  getOrderFeedbackList,
  getMonthlyFeedbackList,
  getComplaintsList,
  deletePartyMaster
} from '@/app/actions/partyMaster';
import { getDistrictsCentral } from '@/app/actions/centralLocationMaster';
import { getPartyWorkspaceData } from '@/app/actions/partyWorkspaceData';
import {
  createPartyWorkspaceScope, readPartyWorkspaceCache, fetchPartyWorkspaceResource,
  invalidatePartyWorkspace, PARTY_WORKSPACE_UPDATED
} from '@/utils/partyWorkspaceCache';
import { getTransferredLeads, confirmLeadTransfer, confirmAndPurgeLeadTransfer, revertLeadTransferToStage08 } from '@/app/actions/partyHandoff';
import { INDIAN_STATE_DISTRICTS, ALL_INDIAN_STATES } from '@/config/indianStateDistricts';
import StageDataTable from './StageDataTable';
import StageConfigModal, { B2B_OPERATIONAL_STATUSES } from './StageConfigModal';
import styles from './PartyMaster.module.css';
import PartyMasterDashboard, { PartyTable } from './PartyMasterDashboard';
import { PartyMobileCardList, PartyMobileNav } from './PartyMobileCard';
import { getUserBranchAccess, matchesEntityBranchScope, getScopedBranchFilterOptions, matchesCompanyToken, expandCompanyAliases } from '@/utils/branchAccess';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import { getSubItemPermissions } from '@/utils/permissionUtils';
import { ExportSplitButton, useDataPowers } from '@/components/common/TableDataActions';
import { downloadExcelRows } from '@/utils/excelTemplateBuilder';
import MaskedPhoneDisplay from '../common/MaskedPhoneDisplay';
import { buildPartyContactEntries, extractAllPartyPhones, getPartyContactGroupPhones } from './partyContactUtils';
import { subscribeModuleDeepLink } from '@/utils/notificationDeepLink';
import { PRODUCT_GROUPS } from '@/config/productCatalog';
import useTableColumnResize, { ColumnResizer } from '@/utils/tableColumnResize';
const INDIAN_STATES = ALL_INDIAN_STATES;

const DEFAULT_PARTY_COL_WIDTHS = {
  select: 40,
  index: 50,
  party_code: 180,
  firm_name: 260,
  company_state: 180,
  current_stage: 160,
  pipeline: 340,
  status: 120,
  actions: 124
};

const ALL_CLIENT_TEAM_ROLES = [
  { id: 'NSM', label: 'NSM (National Sales Manager)' },
  { id: 'RSM', label: 'RSM (Regional Sales Manager)' },
  { id: 'ASM', label: 'ASM (Area Sales Manager)' },
  { id: 'Sales Executive', label: 'Sales Executive (TSE / Field Rep)' },
  { id: 'Telecaller', label: 'Telecaller (Order Taking & Followup)' },
  { id: 'Sales Coordinator', label: 'Sales Coordinator (Backend Desk)' },
  { id: 'CRM', label: 'CRM (Relationship Manager)' },
  { id: 'Service Person', label: 'Service Person (Service & Technical Support)' }
];

/**
 * Reusable Chip / Tag Input Component
 * Type and press Enter to create chip, or select from filtered suggestions
 */
function ChipInput({ chips = [], onChange, placeholder = 'Type and press Enter...', suggestions = [] }) {
  const [inputVal, setInputVal] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      const val = inputVal.trim();
      if (val && !chips.includes(val)) {
        onChange([...chips, val]);
        setInputVal('');
        setShowDropdown(false);
      }
    }
  };

  const addChip = (item) => {
    if (!chips.includes(item)) {
      onChange([...chips, item]);
      setInputVal('');
      setShowDropdown(false);
    }
  };

  const removeChip = (idxToRemove) => {
    onChange(chips.filter((_, i) => i !== idxToRemove));
  };

  const filtered = suggestions.filter(s =>
    typeof s === 'string' && s.toLowerCase().includes(inputVal.toLowerCase()) && !chips.includes(s)
  );

  return (
    <div className="relative w-full">
      <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 bg-surface border border-solid border-line-strong rounded-lg min-h-[42px] focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/20 transition-colors">
        {chips.map((chip, idx) => (
          <span
            key={idx}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-solid border-blue-500/30 rounded-md text-xs font-semibold"
          >
            {chip}
            <button
              type="button"
              onClick={() => removeChip(idx)}
              className="bg-transparent border-0 text-blue-600 dark:text-blue-300 hover:text-blue-800 dark:hover:text-blue-100 cursor-pointer p-0 flex items-center"
            >
              <X size={13} />
            </button>
          </span>
        ))}
        <input
          type="text"
          value={inputVal}
          onChange={e => { setInputVal(e.target.value); setShowDropdown(true); }}
          onFocus={() => setShowDropdown(true)}
          onBlur={() => setTimeout(() => setShowDropdown(false), 220)}
          onKeyDown={handleKeyDown}
          placeholder={chips.length === 0 ? placeholder : 'Type more + Enter...'}
          className="flex-1 min-w-[130px] bg-transparent border-0 text-ink outline-none text-[13px] placeholder:text-muted"
        />
      </div>

      {showDropdown && inputVal.trim() && filtered.length > 0 && (
        <div className="absolute top-full left-0 right-0 bg-surface border border-solid border-line-strong rounded-lg mt-1 max-h-[180px] overflow-y-auto z-60 shadow-xl">
          {filtered.map((s, i) => (
            <div
              key={i}
              onMouseDown={() => addChip(s)}
              className="px-3 py-2 cursor-pointer text-[13px] text-ink border-0 border-b border-solid border-line last:border-b-0 hover:bg-raised transition-colors"
            >
              + {s}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function PartyMasterModule({
  initialSubTab = 'dashboard',
  activeSubTab = null,
  onSubTabChange = null,
  onNavigateToChannelOps = null,
  userRole = '',
  moduleAccess = {},
  userCompany = '',
  tenantId = null,
  userName = '',
  userEmail = '',
  branchAccess = null,
  adminCompanyFilter = 'All'
}) {
  const effectiveUserName = userName || 'Admin';
  const { canExport } = useDataPowers({ moduleAccess, userRole });
  const canBulkManageS07 = useMemo(() => {
    const roleStr = String(userRole || '').trim().toLowerCase();
    const isMaster = roleStr === 'master_admin' || roleStr === 'masteradmin' || moduleAccess?.is_master_admin === true;
    const isAdmin = isMaster || roleStr === 'admin' || roleStr === 'superadmin';
    if (isAdmin) return true;
    const s07Perm = getSubItemPermissions(moduleAccess, userRole, 'party', 's07');
    const hasBulkPower =
      moduleAccess?.can_bulk_actions === true ||
      moduleAccess?.party?.is_manager === true ||
      moduleAccess?.is_manager === true;
    return s07Perm.view === true && s07Perm.edit === true && hasBulkPower;
  }, [userRole, moduleAccess]);
  const effectiveTenantId = useMemo(() => {
    if (tenantId && tenantId !== 'default' && tenantId !== '00000000-0000-0000-0000-000000000001') {
      return tenantId;
    }
    const comp = (userCompany || '').toLowerCase().trim();
    if (comp.includes('supuja')) return '0a37b8e8-1c28-4e19-8891-951fc3f8f8af';
    if (comp.includes('testing')) return '922d3e72-6588-457f-a562-4f1bdbf10d98';
    return tenantId || '00000000-0000-0000-0000-000000000001';
  }, [tenantId, userCompany]);

  const isSwanWorkspace = effectiveTenantId === '00000000-0000-0000-0000-000000000001';
  const effectiveBranchAccess = useMemo(() => {
    if (branchAccess && typeof branchAccess === 'object') return branchAccess;
    return getUserBranchAccess({ userCompany, moduleAccess, userRole, isSwanWorkspace }, effectiveTenantId);
  }, [branchAccess, userCompany, moduleAccess, userRole, isSwanWorkspace, effectiveTenantId]);

  const scopedCompanyOptions = useMemo(() => (
    getScopedBranchFilterOptions(effectiveBranchAccess, isSwanWorkspace ? ['NSG', 'NSMLR', 'NSTLP', 'NSE1', 'NSE2', 'NSE3', 'NSE4', 'NSACPL1'] : [])
  ), [effectiveBranchAccess, isSwanWorkspace]);

  const defaultCompanyToken = scopedCompanyOptions[0] || effectiveBranchAccess?.primaryCompany || (isSwanWorkspace ? 'NSMLR' : '');

  const matchesPartyBranch = useCallback((item) => {
    const rawCompany = item?.our_company || item?.party?.our_company || item?.lead?.our_company || '';
    const companyToken = rawCompany || (isSwanWorkspace ? 'NSMLR' : '');
    if (!companyToken) return true;
    return matchesEntityBranchScope(companyToken, effectiveBranchAccess, adminCompanyFilter);
  }, [effectiveBranchAccess, adminCompanyFilter, isSwanWorkspace]);

  const [activeTab, setActiveTab] = useState(() => {
    const raw = activeSubTab || initialSubTab || 'dashboard';
    if (['order_followup', 'order_feedback', 'monthly_feedback', 'complaints'].includes(raw)) return 'dashboard';
    return raw;
  });
  // Stage Configuration Modal State (S01 to S08 popup on table action)
  const [isStageModalOpen, setIsStageModalOpen] = useState(false);
  const [allStageTableView, setAllStageTableView, isAllStageMobile] = useTableViewPreference('Party/PartyMasterModule-1');
  const [s00TableView, setS00TableView] = useTableViewPreference('Party/PartyMasterModule-2');
  const [reportTableView, setReportTableView] = useTableViewPreference('Party/PartyMasterModule-3');
  const [activeS00ActionMenuId, setActiveS00ActionMenuId] = useState(null);

  useEffect(() => {
    const handleOutsideClick = () => setActiveS00ActionMenuId(null);
    if (activeS00ActionMenuId) {
      window.addEventListener('click', handleOutsideClick);
      return () => window.removeEventListener('click', handleOutsideClick);
    }
  }, [activeS00ActionMenuId]);

  // Column resizing hook for Party Master Table
  const {
    columnWidths: partyColWidths,
    isResizing: isPartyResizing,
    handleMouseDown: handlePartyResizeStart,
    handleTouchStart: handlePartyTouchStart,
    handleDoubleClickReset: handlePartyReset,
    getTableTotalWidth: getPartyTotalWidth
  } = useTableColumnResize(DEFAULT_PARTY_COL_WIDTHS, 'party_master_col_widths');

  useEffect(() => {
    if (activeSubTab && activeSubTab !== activeTab) {
      if (['order_followup', 'order_feedback', 'monthly_feedback', 'complaints'].includes(activeSubTab)) {
        if (onNavigateToChannelOps) {
          onNavigateToChannelOps(activeSubTab);
        } else if (onSubTabChange) {
          onSubTabChange(activeSubTab);
        }
        return;
      }
      setActiveTab(activeSubTab);
      setIsStageModalOpen(false);
    }
  }, [activeSubTab, activeTab, onNavigateToChannelOps, onSubTabChange]);

  useEffect(() => {
    if (['order_followup', 'order_feedback', 'monthly_feedback', 'complaints'].includes(activeTab)) {
      if (onNavigateToChannelOps) {
        onNavigateToChannelOps(activeTab);
      } else if (onSubTabChange) {
        onSubTabChange(activeTab);
      }
    }
  }, [activeTab, onNavigateToChannelOps, onSubTabChange]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isStageModalOpen) {
        setIsStageModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isStageModalOpen]);
  const scopeAccessKey = JSON.stringify(moduleAccess || {});
  const scope = useMemo(() => createPartyWorkspaceScope({
    tenantId: effectiveTenantId, company: userCompany, userEmail, userRole, moduleAccess: JSON.parse(scopeAccessKey)
  }), [effectiveTenantId, userCompany, userEmail, userRole, scopeAccessKey]);
  const contextKey = scope?.key || JSON.stringify([effectiveTenantId, userCompany, userEmail, userRole]);
  const contextRef = useRef(contextKey);
  useEffect(() => {
    contextRef.current = contextKey;
    return () => { contextRef.current = null; };
  }, [contextKey]);
  const initialRequestRef = useRef(0);
  const supportingRequestRef = useRef({});
  const activeTabRef = useRef(activeTab);
  useEffect(() => { activeTabRef.current = activeTab; }, [activeTab]);
  const [dataContext, setDataContext] = useState(contextKey);
  const [partyRows, setParties] = useState([]);
  const parties = useMemo(() => (
    (dataContext === contextKey ? partyRows : []).filter(matchesPartyBranch)
  ), [dataContext, contextKey, partyRows, matchesPartyBranch]);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(false);

  // Filters & Search for R03 Report
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL'); // 'ALL' | 'Distributor' | 'Dealer' | 'Sub-Dealer'
  const [statusFilter, setStatusFilter] = useState('ALL'); // 'ALL' | 'Active' | 'Draft' | 'S00' | 'EVERYTHING'
  const [billingFilter, setBillingFilter] = useState('ALL'); // 'ALL' | 'DIRECT_COMPANY_BILLING' | 'DISTRIBUTOR_BILLED' | 'DEALER_BILLED'
  const [companyFilter, setCompanyFilter] = useState('ALL'); // 'ALL' | 'NSMLR' | 'NSTLP'
  const [stateFilter, setStateFilter] = useState('ALL');
  const [stageFilter, setStageFilter] = useState('ALL');

  // Wizard States (S00 to S07)
  const [showWizard, setShowWizard] = useState(false);
  const [wizardStep, setWizardStep] = useState('S00'); // 'S00' | 'S01' | 'S02' | 'S03' | 'S04' | 'S05' | 'S06' | 'S07'
  const [activePartyId, setActivePartyId] = useState(null);
  const pendingPartyDeepLinkRef = useRef(null);

  useEffect(() => {
    return subscribeModuleDeepLink('party', (payload) => {
      if (!payload) return;
      setStatusFilter('ALL');
      setStageFilter('ALL');
      if (payload.stage) {
        setActiveTab(String(payload.stage).toLowerCase());
      }
      if (payload.q !== undefined) {
        setSearchTerm(String(payload.q || ''));
      }
      if (payload.partyId) {
        setActivePartyId(payload.partyId);
        pendingPartyDeepLinkRef.current = {
          partyId: String(payload.partyId),
          q: String(payload.q || '').trim().toLowerCase()
        };
      }
    });
  }, []);

  useEffect(() => {
    const dl = pendingPartyDeepLinkRef.current;
    if (!dl || !Array.isArray(parties) || parties.length === 0) return;
    const matched = parties.find((p) => String(p.id) === dl.partyId);
    if (matched) {
      pendingPartyDeepLinkRef.current = null;
      setActivePartyId(matched.id);
      if (!searchTerm && (matched.firm_name || matched.party_universal_code)) {
        setSearchTerm(matched.party_universal_code || matched.firm_name);
      }
    }
  }, [parties]);
  const [wizardParty, setWizardParty] = useState(null);
  const [s00ContactTab, setS00ContactTab] = useState('biz'); // 'biz' | 'person1' | 'person2' | 'person3'

  // S00 Form State (With All Specific Contact Fields)
  const [s00Form, setS00Form] = useState({
    our_company: defaultCompanyToken || (isSwanWorkspace ? 'NSMLR' : ''),
    party_type: 'Dealer',
    firm_name: '',
    legal_name: '',
    constitution_type: 'PROPRIETORSHIP',
    external_sap_code: '',
    gstin: '',
    pan: '',
    address: '',
    state_name: 'Punjab',
    district_name: 'Amritsar',
    tehsil: '',
    block_name: '',
    city_village: '',
    sales_target_location_id: null,
    pincode: '',
    order_category: 'Rotavator',
    
    // Official Business Contacts
    biz_contact_no_1: '',
    biz_contact_no_2: '',
    biz_alt_no_1: '',
    biz_alt_no_2: '',
    biz_email_1: '',
    biz_email_2: '',
    biz_alt_email_1: '',
    biz_alt_email_2: '',

    // Contact Person 1
    contact_person_name_1: '',
    contact_mobile_1_1: '',
    contact_mobile_1_2: '',
    contact_alt_mobile_1_1: '',
    contact_alt_mobile_1_2: '',
    contact_email_1_2: '',
    contact_alt_email_1_1: '',

    // Contact Person 2
    contact_person_name_2: '',
    contact_mobile_2_1: '',
    contact_mobile_2_2: '',
    contact_alt_mobile_2_1: '',
    contact_alt_mobile_2_2: '',
    contact_email_2_2: '',
    contact_alt_email_2_1: '',

    // Contact Person 3
    contact_person_name_3: '',
    contact_mobile_3_1: '',
    contact_mobile_3_2: '',
    contact_alt_mobile_3_1: '',
    contact_alt_mobile_3_2: '',
    contact_email_3_1: '',
    contact_email_3_2: '',
    contact_alt_email_3_1: ''
  });

  // Step Data States (Territory Coverage exclusively moved to S05)
  const [s01DistForm, setS01DistForm] = useState({
    zone: 'North Zone',
    state: 'Punjab',
    district: '',
    districts: []
  });

  const [s02DealerForm, setS02DealerForm] = useState({
    parent_distributor_id: '',
    showroom_area_sqft: 2500,
    dealership_type: 'EXCLUSIVE_SWAN'
  });

  const [s03SubDealerForm, setS03SubDealerForm] = useState({
    parent_dealer_id: ''
  });

  const [s04CommForm, setS04CommForm] = useState({
    credit_limit: 500000,
    credit_days: 30,
    security_deposit_amount: 100000,
    security_deposit_date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()),
    security_mode: 'Cheque',
    receipt_no: '',
    billing_route_type: 'DIRECT_COMPANY_BILLING',
    distributor_commission_percent: 2.5,
    billing_first_date: '',
    billing_first_amount: '',
    billing_first_status: 'Pending'
  });

  // Combined S05 Product Authorization & Territory Allocation
  const [s05SelectedProducts, setS05SelectedProducts] = useState(['ROTAVATOR', 'SPARE_PARTS']);
  const [s06ProductCategory, setS06ProductCategory] = useState('Both'); // 'Implement' | 'Spare Part' | 'Both'
  const [s05TerritoryForm, setS05TerritoryForm] = useState({
    zone: 'North Zone',
    state: 'Punjab',
    district: 'Ludhiana',
    tehsil_area: 'Khanna',
    market_coverage_chips: ['Khanna Mandi', 'Samrala Road', 'Doraha Bypass'],
    territory_type: 'Exclusive'
  });

  // S07 Team Assignments (All 8 Roles Supported with Multi-Employee Chips)
  const [s06TeamMap, setS06TeamMap] = useState({
    NSM: [],
    RSM: [],
    ASM: [],
    'Sales Executive': [],
    Telecaller: [],
    'Sales Coordinator': [],
    CRM: [],
    'Service Person': []
  });

  const [activationErrors, setActivationErrors] = useState([]);

  // 360 View Modal
  const [view360Party, setView360Party] = useState(null);
  const [party360Data, setParty360Data] = useState(null);

  // Operations Data States
  const [orderFollowups, setOrderFollowups] = useState([]);
  const [orderFeedbacks, setOrderFeedbacks] = useState([]);
  const [monthlyFeedbacks, setMonthlyFeedbacks] = useState([]);
  const [complaints, setComplaints] = useState([]);

  // Location Master States & Districts
  const [locationStates, setLocationStates] = useState([]);
  const [s00Districts, setS00Districts] = useState(INDIAN_STATE_DISTRICTS['Punjab'] || []);
  const [s05Districts, setS05Districts] = useState(INDIAN_STATE_DISTRICTS['Punjab'] || []);

  // Transferred Leads from Stage 07 & S08 Activation states
  const [rawTransferredLeads, setTransferredLeads] = useState([]);
  const transferredLeads = useMemo(() => (
    rawTransferredLeads.filter(matchesPartyBranch)
  ), [rawTransferredLeads, matchesPartyBranch]);
  const [loadingTransfers, setLoadingTransfers] = useState(false);
  const [s08ActivationStatus, setS08ActivationStatus] = useState('Active');
  const [s08SubStage, setS08SubStage] = useState('Regular (Credit Allowed)');
  const [s08Remarks, setS08Remarks] = useState('');
  const [stageConfirmedMap, setStageConfirmedMap] = useState({});

  // Centered Alert/Success Modal state (replaces browser native window.alert)
  const [centerAlert, setCenterAlert] = useState({
    isOpen: false,
    title: '',
    message: '',
    partnerName: '',
    partnerCode: '',
    status: 'Active',
    type: 'success', // 'success' | 'warning' | 'error'
    confirmText: 'OK',
    onConfirm: null
  });

  // Party Deletion confirmation state
  const [deleteConfirmParty, setDeleteConfirmParty] = useState(null);
  const [isDeletingParty, setIsDeletingParty] = useState(false);

  // Shared Persistent Search, Branch, Channel Tier, State & State-Dependent District filters across All Party Stage, S00, and S01-S08
  const [sharedStageSearch, setSharedStageSearch] = useState('');
  const [sharedStageCompanyFilter, setSharedStageCompanyFilter] = useState('ALL');
  const [sharedStageTierFilter, setSharedStageTierFilter] = useState('ALL');
  const [sharedStageStateFilter, setSharedStageStateFilter] = useState('ALL');
  const [sharedStageDistrictFilter, setSharedStageDistrictFilter] = useState('ALL');
  const [dynamicBranches, setDynamicBranches] = useState([]);

  useEffect(() => {
    let isMounted = true;
    getTenantBranches('New Swan Group')
      .then(res => {
        if (isMounted && res?.success && Array.isArray(res.branches)) {
          setDynamicBranches(res.branches.filter(b => b.is_active !== false));
        }
      })
      .catch(() => {});
    return () => { isMounted = false; };
  }, []);

  // S00 Search, Filters and Pagination states (bound to shared stage filters)
  const s00SearchTerm = sharedStageSearch;
  const setS00SearchTerm = setSharedStageSearch;
  const [s00StatusFilter, setS00StatusFilter] = useState('ALL'); // 'ALL' | 'PENDING' | 'CONFIRMED'
  const [s00PageSize, setS00PageSize] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const s = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (s.defaultPageSize) return s.defaultPageSize === 'All' ? 100000 : parseInt(s.defaultPageSize, 10) || 15;
      } catch (e) {}
    }
    return 15;
  });
  const [s00CurrentPage, setS00CurrentPage] = useState(1);

  // All Party Stage States (search, branch, tier, state & district bound to shared stage filters)
  const [allStageFilter, setAllStageFilter] = useState('ALL'); // 'ALL' | 'S00' | 'S01' | 'S02' | 'S03' | 'S04' | 'S05' | 'S06' | 'S07' | 'S08'
  const allStageSearch = sharedStageSearch;
  const setAllStageSearch = setSharedStageSearch;
  const allStageTierFilter = sharedStageTierFilter;
  const setAllStageTierFilter = setSharedStageTierFilter;
  const allStageCompanyFilter = sharedStageCompanyFilter;
  const setAllStageCompanyFilter = setSharedStageCompanyFilter;
  const allStageStateFilter = sharedStageStateFilter;
  const setAllStageStateFilter = setSharedStageStateFilter;
  const allStageDistrictFilter = sharedStageDistrictFilter;
  const setAllStageDistrictFilter = setSharedStageDistrictFilter;
  const [allStageStatusFilter, setAllStageStatusFilter] = useState('ALL');

  const handleSharedStageStateChange = useCallback((newState) => {
    setSharedStageStateFilter(newState);
    setSharedStageDistrictFilter('ALL');
    setS00CurrentPage(1);
    setAllStageCurrentPage(1);
  }, []);
  const [allStagePageSize, setAllStagePageSize] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const s = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (s.defaultPageSize) return s.defaultPageSize === 'All' ? 100000 : parseInt(s.defaultPageSize, 10) || 15;
      } catch (e) {}
    }
    return 15;
  });
  const [allStageCurrentPage, setAllStageCurrentPage] = useState(1);
  const [selectedAllStageIds, setSelectedAllStageIds] = useState([]);

  // R03 Report Row Selection, Column Visibility and Pagination states
  const [reportPageSize, setReportPageSize] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const s = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (s.defaultPageSize) return s.defaultPageSize === 'All' ? 100000 : parseInt(s.defaultPageSize, 10) || 15;
      } catch (e) {}
    }
    return 15;
  });
  const [reportCurrentPage, setReportCurrentPage] = useState(1);
  const [selectedPartyIds, setSelectedPartyIds] = useState([]);
  const [showColumnSelector, setShowColumnSelector] = useState(false);
  const [visibleColumns, setVisibleColumns] = useState({
    serialNo: true,
    partyCode: true,
    firmName: true,
    legalName: false,
    tier: true,
    company: true,
    parentFirm: true,
    constitution: false,
    contactPerson: true,
    mobile: true,
    email: false,
    state: true,
    district: true,
    tehsilCity: false,
    gstin: true,
    pan: false,
    billingRoute: true,
    securityDeposit: true,
    productCategory: true,
    onboardingStage: true,
    accountStatus: true,
    createdDate: false,
    actions: true
  });

  const refreshTransferredLeads = useCallback(async () => {
    const requestContext = contextKey;
    try {
      const transRes = await fetchPartyWorkspaceResource(scope, 'transfers', async () => {
        const result = await getPartyWorkspaceData(effectiveTenantId, 'transfers');
        if (!result.success) throw new Error(result.error);
        return result.data;
      });
      if (contextRef.current === requestContext) setTransferredLeads(transRes || []);
    } catch (err) {
      console.warn('Could not refresh transferred leads:', err);
    }
  }, [effectiveTenantId, contextKey, scope]);

  const loadSupportingData = useCallback(async section => {
    const requestId = (supportingRequestRef.current[section] || 0) + 1;
    supportingRequestRef.current[section] = requestId;
    let fresh = false;
    const isCurrent = () => contextRef.current === contextKey && supportingRequestRef.current[section] === requestId;
    const apply = data => {
      if (!data || !isCurrent()) return;
      if (section === 'reference') {
        if (Array.isArray(data.employees)) setEmployees(data.employees);
        if (Array.isArray(data.states)) setLocationStates(data.states);
        if (data.districts?.length) {
          const names = data.districts.map(d => d.district_name || d.name);
          setS00Districts(names);
          setS05Districts(names);
        }
      } else {
        if (Array.isArray(data.orderFollowups)) setOrderFollowups(data.orderFollowups);
        if (Array.isArray(data.orderFeedbacks)) setOrderFeedbacks(data.orderFeedbacks);
        if (Array.isArray(data.monthlyFeedbacks)) setMonthlyFeedbacks(data.monthlyFeedbacks);
        if (Array.isArray(data.complaints)) setComplaints(data.complaints);
      }
    };
    void readPartyWorkspaceCache(scope, `party:${section}`).then(data => { if (!fresh) apply(data); });
    try {
      const data = await fetchPartyWorkspaceResource(scope, `party:${section}`, async () => {
        const result = await getPartyWorkspaceData(effectiveTenantId, section, userCompany);
        if (!result.success) throw new Error(result.error);
        return result.data;
      });
      fresh = true;
      apply(data);
    } catch (err) { console.warn(`Party ${section} refresh failed:`, err); }
  }, [effectiveTenantId, userCompany, contextKey, scope]);

  const loadInitialData = useCallback(async (force = true) => {
    const requestId = ++initialRequestRef.current;
    if (force !== false) invalidatePartyWorkspace(scope, 'party');
    const isCurrent = () => contextRef.current === contextKey && initialRequestRef.current === requestId;
    let fresh = false;
    const apply = data => {
      if (!Array.isArray(data) || !isCurrent()) return;
      setDataContext(contextKey);
      setParties(data);
      setLoading(false);
    };
    setLoading(true);
    if (force === false) void readPartyWorkspaceCache(scope, 'parties').then(data => { if (!fresh) apply(data); });
    try {
      const data = await fetchPartyWorkspaceResource(scope, 'parties', async () => {
        const result = await getPartyWorkspaceData(effectiveTenantId);
        if (!result.success) throw new Error(result.error);
        return result.data;
      });
      fresh = true;
      apply(data);
    } catch (err) { console.warn('Party list refresh failed; keeping available rows:', err); }
    finally { if (isCurrent()) setLoading(false); }
    if (isCurrent()) {
      // Start these after the list request so supporting actions cannot queue ahead of it.
      void loadSupportingData('reference');
      void refreshTransferredLeads();
      if (activeTabRef.current === 'dashboard') void loadSupportingData('dashboard');
    }
  }, [effectiveTenantId, contextKey, scope, loadSupportingData, refreshTransferredLeads]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setParties([]);
      setTransferredLeads([]);
      setEmployees([]);
      setOrderFollowups([]);
      setOrderFeedbacks([]);
      setMonthlyFeedbacks([]);
      setComplaints([]);
      void loadInitialData(false);
    }, 0);
    return () => { clearTimeout(timer); initialRequestRef.current++; };
  }, [loadInitialData]);

  useEffect(() => {
    if (activeTab === 'dashboard' && dataContext === contextKey && partyRows.length > 0) void loadSupportingData('dashboard');
  }, [activeTab, dataContext, contextKey, partyRows.length, loadSupportingData]);

  useEffect(() => {
    const onUpdate = event => {
      if (event.detail?.workspace === scope?.workspace && event.detail?.source !== 'party') void loadInitialData(false);
    };
    window.addEventListener(PARTY_WORKSPACE_UPDATED, onUpdate);
    return () => window.removeEventListener(PARTY_WORKSPACE_UPDATED, onUpdate);
  }, [scope, loadInitialData]);

  // When activeTab changes to s00, immediately refresh transferred leads
  useEffect(() => {
    const timer = setTimeout(() => { if (activeTab === 's00') void refreshTransferredLeads(); }, 0);
    return () => clearTimeout(timer);
  }, [activeTab, refreshTransferredLeads]);

  // Realtime subscription and window event listener for instant S00 updates
  useEffect(() => {
    const handleLocalUpdate = () => {
      refreshTransferredLeads();
    };
    window.addEventListener('party_transferred_updated', handleLocalUpdate);

    let supabaseChannel = null;
    try {
      const supabase = createClient();
      supabaseChannel = supabase
        .channel('realtime_party_s00_transfers')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'lead_party_handoffs' }, () => {
          refreshTransferredLeads();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'party_master' }, () => {
          refreshTransferredLeads();
        })
        .subscribe();
    } catch (realtimeErr) {
      console.warn('Realtime handoffs subscription error:', realtimeErr);
    }

    // Interval polling when viewing s00 (every 10s fallback)
    const pollTimer = setInterval(() => {
      if (activeTab === 's00') {
        refreshTransferredLeads();
      }
    }, 10000);

    return () => {
      window.removeEventListener('party_transferred_updated', handleLocalUpdate);
      clearInterval(pollTimer);
      if (supabaseChannel) {
        try {
          const supabase = createClient();
          supabase.removeChannel(supabaseChannel);
        } catch (_) {}
      }
    };
  }, [refreshTransferredLeads, activeTab]);

  const handleS00StateChange = async (newState) => {
    const fallbackDists = INDIAN_STATE_DISTRICTS[newState] || [];
    setS00Form(prev => ({
      ...prev,
      state_name: newState,
      district_name: fallbackDists.length > 0 ? fallbackDists[0] : ''
    }));
    setS00Districts(fallbackDists);

    try {
      const stObj = locationStates.find(s => (s.state_name || s.name || '').toLowerCase() === newState.toLowerCase());
      const dbDists = await getDistrictsCentral(stObj?.id || null, newState);
      if (dbDists && dbDists.length > 0) {
        const names = dbDists.map(d => d.district_name || d.name);
        setS00Districts(names);
        setS00Form(prev => ({
          ...prev,
          district_name: names.includes(prev.district_name) ? prev.district_name : (names[0] || '')
        }));
      }
    } catch (err) {
      console.warn('Could not fetch districts from Location Master for S00:', err);
    }
  };

  const handleS05StateChange = async (newState) => {
    const fallbackDists = INDIAN_STATE_DISTRICTS[newState] || [];
    setS05TerritoryForm(prev => ({
      ...prev,
      state: newState,
      district: fallbackDists.length > 0 ? fallbackDists[0] : ''
    }));
    setS05Districts(fallbackDists);

    try {
      const stObj = locationStates.find(s => (s.state_name || s.name || '').toLowerCase() === newState.toLowerCase());
      const dbDists = await getDistrictsCentral(stObj?.id || null, newState);
      if (dbDists && dbDists.length > 0) {
        const names = dbDists.map(d => d.district_name || d.name);
        setS05Districts(names);
        setS05TerritoryForm(prev => ({
          ...prev,
          district: names.includes(prev.district) ? prev.district : (names[0] || '')
        }));
      }
    } catch (err) {
      console.warn('Could not fetch districts from Location Master for S05:', err);
    }
  };

  const loadOperationsData = async (tab) => {
    if (tab === 'order_followup') {
      const data = await getOrderFollowups(effectiveTenantId);
      setOrderFollowups(data);
    } else if (tab === 'order_feedback') {
      const data = await getOrderFeedbackList(effectiveTenantId);
      setOrderFeedbacks(data);
    } else if (tab === 'monthly_feedback') {
      const data = await getMonthlyFeedbackList(effectiveTenantId);
      setMonthlyFeedbacks(data);
    } else if (tab === 'complaints') {
      const data = await getComplaintsList(effectiveTenantId);
      setComplaints(data);
    }
  };

  const switchTab = (newTab, keepModal = false) => {
    if (['order_followup', 'order_feedback', 'monthly_feedback', 'complaints'].includes(newTab)) {
      if (onNavigateToChannelOps) {
        onNavigateToChannelOps(newTab);
      } else if (onSubTabChange) {
        onSubTabChange(newTab);
      }
      return;
    }
    setActiveTab(newTab);
    if (!keepModal) {
      setIsStageModalOpen(false);
    }
    if (onSubTabChange) {
      onSubTabChange(newTab);
    }
  };

  const handleTabChange = (newTab) => {
    switchTab(newTab);
  };

  // Filtered Distributors & Dealers for Dropdowns
  const activeDistributors = useMemo(() => {
    return parties.filter(p => p.party_type === 'Distributor');
  }, [parties]);

  const activeDealers = useMemo(() => {
    return parties.filter(p => p.party_type === 'Dealer');
  }, [parties]);

  // Employee Names List for Chip Suggestions
  const employeeNames = useMemo(() => {
    return employees.map(e => e.emp_name);
  }, [employees]);

  // Filtered R03 Report List
  const filteredParties = useMemo(() => {
    return parties.filter(p => {
      const term = searchTerm.trim().toLowerCase();
      const isUnconfirmedHandoff = p.party_status === 'Draft_From_Lead' || p.onboarding_stage === 'S00_Party_Entry';

      const matchesSearch = !term || (
        (p.firm_name && p.firm_name.toLowerCase().includes(term)) ||
        (p.legal_name && p.legal_name.toLowerCase().includes(term)) ||
        (p.external_sap_code && p.external_sap_code.toLowerCase().includes(term)) ||
        (p.meta?.external_sap_code && p.meta.external_sap_code.toLowerCase().includes(term)) ||
        (p.party_universal_code && p.party_universal_code.toLowerCase().includes(term)) ||
        (p.distributor_code && p.distributor_code.toLowerCase().includes(term)) ||
        (p.dealer_code && p.dealer_code.toLowerCase().includes(term)) ||
        (p.sub_dealer_code && p.sub_dealer_code.toLowerCase().includes(term)) ||
        extractAllPartyPhones(p).some(ph => ph.toLowerCase().includes(term)) ||
        (p.owner_name && p.owner_name.toLowerCase().includes(term)) ||
        (p.contact_person_name_1 && p.contact_person_name_1.toLowerCase().includes(term)) ||
        (p.gstin && p.gstin.toLowerCase().includes(term)) ||
        (p.pan && p.pan.toLowerCase().includes(term)) ||
        (p.state_name && p.state_name.toLowerCase().includes(term)) ||
        (p.district_name && p.district_name.toLowerCase().includes(term)) ||
        (p.parent_distributor_name && p.parent_distributor_name.toLowerCase().includes(term)) ||
        (p.parent_dealer_name && p.parent_dealer_name.toLowerCase().includes(term))
      );

      const matchesType = typeFilter === 'ALL' || p.party_type === typeFilter;
      const matchesBilling = billingFilter === 'ALL' || p.billing_route_type === billingFilter;
      const matchesCompany = companyFilter === 'ALL' || 
        ((companyFilter === 'NSTL' || companyFilter === 'NSTLP')
          ? (p.our_company === 'NSTL' || p.our_company === 'NSTLP')
          : (p.our_company || 'NSMLR') === companyFilter);
      
      const matchesState = stateFilter === 'ALL' || (p.state_name || '').toLowerCase() === stateFilter.toLowerCase();
      const matchesStage = stageFilter === 'ALL' || (p.onboarding_stage || '').toLowerCase().includes(stageFilter.toLowerCase());

      let matchesStatus = true;
      if (statusFilter === 'ALL') {
        // By default show all official channel partners (exclude raw unconfirmed S00 handoffs)
        matchesStatus = !isUnconfirmedHandoff;
      } else if (statusFilter === 'Active') {
        matchesStatus = (p.final_status === 'Active' || p.party_status === 'Active') && !isUnconfirmedHandoff;
      } else if (statusFilter === 'Draft') {
        matchesStatus = (p.final_status !== 'Active' && p.party_status !== 'Active') && !isUnconfirmedHandoff;
      } else if (statusFilter === 'S00') {
        matchesStatus = isUnconfirmedHandoff;
      } else if (statusFilter === 'EVERYTHING') {
        matchesStatus = true;
      }

      return matchesSearch && matchesType && matchesStatus && matchesBilling && matchesCompany && matchesState && matchesStage;
    });
  }, [parties, searchTerm, typeFilter, statusFilter, billingFilter, companyFilter, stateFilter, stageFilter]);

  // S00 Filtered & Paginated Leads
  const filteredS00Leads = useMemo(() => {
    return transferredLeads.filter(lead => {
      const isConfirmed = lead.transfer_status === 'CONFIRMED';
      if (s00StatusFilter === 'PENDING' && isConfirmed) return false;
      if (s00StatusFilter === 'CONFIRMED' && !isConfirmed) return false;

      // Shared Branch / Company Filter
      if (sharedStageCompanyFilter !== 'ALL') {
        const rawCodeBranch = (lead.party_universal_code || '').split('-')[1];
        const leadComp = lead.our_company || rawCodeBranch || 'NSMLR';
        if (!matchesCompanyToken(leadComp, expandCompanyAliases(sharedStageCompanyFilter))) return false;
      }

      // Shared Channel Tier Filter
      if (sharedStageTierFilter !== 'ALL' && (lead.party_type || '').trim().toLowerCase() !== sharedStageTierFilter.trim().toLowerCase()) {
        return false;
      }

      // Shared State Filter
      const leadState = (lead.state_name || lead.state || '').trim().toLowerCase();
      if (sharedStageStateFilter !== 'ALL' && leadState !== sharedStageStateFilter.trim().toLowerCase()) {
        return false;
      }

      // Shared State-Dependent District Filter
      if (sharedStageStateFilter !== 'ALL' && sharedStageDistrictFilter !== 'ALL') {
        const leadDist = (lead.district_name || lead.city || '').trim().toLowerCase();
        if (leadDist !== sharedStageDistrictFilter.trim().toLowerCase()) return false;
      }

      if (!s00SearchTerm) return true;
      const term = s00SearchTerm.trim().toLowerCase();
      const code = (lead.lead_universal_id || '').toLowerCase();
      const firm = (lead.firm_name || lead.lead_name || '').toLowerCase();
      const contact = (lead.contact_person || lead.lead_name || '').toLowerCase();
      const phone = (lead.primary_mobile || '').toLowerCase();
      const state = (lead.state_name || '').toLowerCase();
      const dist = (lead.district_name || '').toLowerCase();
      const comp = (lead.our_company || '').toLowerCase();
      const cat = (lead.order_category || '').toLowerCase();

      return code.includes(term) || firm.includes(term) || contact.includes(term) ||
        phone.includes(term) || state.includes(term) || dist.includes(term) || comp.includes(term) || cat.includes(term);
    });
  }, [transferredLeads, s00StatusFilter, s00SearchTerm, sharedStageCompanyFilter, sharedStageTierFilter, sharedStageStateFilter, sharedStageDistrictFilter]);

  const totalS00Records = filteredS00Leads.length;
  const effectiveS00PageSize = s00PageSize === 'All' ? totalS00Records : Number(s00PageSize);
  const totalS00Pages = effectiveS00PageSize > 0 ? Math.ceil(totalS00Records / effectiveS00PageSize) : 1;
  const validS00CurrentPage = Math.min(Math.max(1, s00CurrentPage), Math.max(1, totalS00Pages));

  const paginatedS00Leads = useMemo(() => {
    if (s00PageSize === 'All') return filteredS00Leads;
    const start = (validS00CurrentPage - 1) * effectiveS00PageSize;
    return filteredS00Leads.slice(start, start + effectiveS00PageSize);
  }, [filteredS00Leads, validS00CurrentPage, effectiveS00PageSize, s00PageSize]);

  // Report Pagination Calculations
  const totalReportRecords = filteredParties.length;
  const effectiveReportPageSize = reportPageSize === 'All' ? totalReportRecords : Number(reportPageSize);
  const totalReportPages = effectiveReportPageSize > 0 ? Math.ceil(totalReportRecords / effectiveReportPageSize) : 1;
  const validReportCurrentPage = Math.min(Math.max(1, reportCurrentPage), Math.max(1, totalReportPages));

  const paginatedReportParties = useMemo(() => {
    if (reportPageSize === 'All') return filteredParties;
    const start = (validReportCurrentPage - 1) * effectiveReportPageSize;
    return filteredParties.slice(start, start + effectiveReportPageSize);
  }, [filteredParties, validReportCurrentPage, effectiveReportPageSize, reportPageSize]);

  // Report Row Selection Handlers
  const isAllReportSelected = useMemo(() => {
    if (paginatedReportParties.length === 0) return false;
    return paginatedReportParties.every(p => selectedPartyIds.includes(p.id));
  }, [paginatedReportParties, selectedPartyIds]);

  const handleToggleSelectAllReport = () => {
    if (isAllReportSelected) {
      const pageIds = new Set(paginatedReportParties.map(p => p.id));
      setSelectedPartyIds(prev => prev.filter(id => !pageIds.has(id)));
    } else {
      const pageIds = paginatedReportParties.map(p => p.id);
      setSelectedPartyIds(prev => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const handleToggleSelectParty = (partyId) => {
    setSelectedPartyIds(prev => {
      if (prev.includes(partyId)) {
        return prev.filter(id => id !== partyId);
      } else {
        return [...prev, partyId];
      }
    });
  };

  const buildPartyReportExportData = (onlySelected = false) => {
    const listToExport = onlySelected
      ? filteredParties.filter(p => selectedPartyIds.includes(p.id))
      : filteredParties;

    if (!listToExport || listToExport.length === 0) {
      alert(onlySelected ? 'No selected party records to export.' : 'No party records available to export.');
      return null;
    }

    const headers = [
      'S.No',
      'Party Universal Code',
      'Channel Code',
      'Firm Name',
      'Legal Name',
      'Party Tier',
      'Operating Company',
      'Parent Distributor / Dealer',
      'Constitution Type',
      'Contact Person',
      'Primary Mobile',
      'Alt Mobile',
      'Email',
      'State',
      'District',
      'Location Name',
      'Pincode',
      'GSTIN',
      'PAN',
      'Billing Route',
      'Security Deposit (INR)',
      'Security Mode',
      'Receipt No',
      '1st Billing Date',
      '1st Billing Amount (INR)',
      '1st Billing Status',
      'Authorized Category',
      'Onboarding Stage',
      'Account Status',
      'Created Date (IST)'
    ];

    const rows = listToExport.map((p, idx) => {
      const parentDist = p.parent_distributor?.firm_name || p.parent_distributor_name || (p.parent_distributor_id ? 'Assigned Distributor' : 'Direct Swan');
      const parentDlr = p.parent_dealer?.firm_name || p.parent_dealer_name || '';
      const parentCombined = [parentDist, parentDlr].filter(Boolean).join(' -> ') || 'Direct Swan';
      const createdDateIST = p.created_at ? new Date(p.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '-';
      const secDep = p.security_deposit_amount || (p.party_commercial_terms?.[0]?.security_deposit_amount) || 0;
      const prodCategory = p.product_category || p.product_authorizations?.[0]?.product_category || p.order_category || 'All Implements';

      return [
        idx + 1,
        p.party_universal_code || '',
        p.distributor_code || p.dealer_code || p.sub_dealer_code || p.party_universal_code || '',
        p.firm_name || '',
        p.legal_name || '',
        p.party_type || '',
        (p.our_company === 'NSTL' || p.our_company === 'NSTLP') ? 'NSTLP' : (p.our_company || 'NSMLR'),
        parentCombined,
        p.constitution_type || 'PROPRIETORSHIP',
        p.contact_person_name_1 || p.owner_name || '',
        p.contact_mobile_1_1 || p.primary_mobile || p.biz_contact_no_1 || '',
        p.biz_contact_no_2 || p.contact_mobile_1_2 || '',
        p.biz_email_1 || p.official_email || '',
        p.state_name || '',
        p.district_name || '',
        p.tehsil || p.city_village || '',
        p.pincode || '',
        p.gstin || '',
        p.pan || '',
        p.billing_route_type || 'DIRECT_COMPANY_BILLING',
        secDep,
        p.security_mode || (p.party_commercial_terms?.[0]?.security_mode) || 'Cheque',
        p.receipt_no || (p.party_commercial_terms?.[0]?.receipt_no) || '',
        p.billing_first_date || '',
        p.billing_first_amount || '',
        p.billing_first_status || '',
        prodCategory,
        p.onboarding_stage || 'S01_Registration',
        p.final_status || p.party_status || 'Draft',
        createdDateIST
      ];
    });

    return { headers, rows };
  };

  // Export Filtered Party Master Report to CSV
  const exportPartyReportCSV = (onlySelected = false) => {
    if (!canExport) return;
    const data = buildPartyReportExportData(onlySelected);
    if (!data) return;

    const csvRows = data.rows.map(row =>
      row.map(val => `"${String(val ?? '').replace(/"/g, '""')}"`).join(',')
    );
    const csvData = '\uFEFF' + [data.headers.join(','), ...csvRows].join('\r\n');
    const blob = new Blob([csvData], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    link.href = url;
    link.setAttribute('download', `Swan_Party_Master_Report_${today}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Export Filtered Party Master Report to Excel (.xlsx)
  const exportPartyReportExcel = async (onlySelected = false) => {
    if (!canExport) return;
    const data = buildPartyReportExportData(onlySelected);
    if (!data) return;

    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    await downloadExcelRows({
      filename: `Swan_Party_Master_Report_${today}.xlsx`,
      sheetName: 'Party Master',
      headers: data.headers,
      rows: data.rows
    });
  };

  // Reset all R03 Report Search & Filter criteria
  const handleResetFilters = () => {
    setSearchTerm('');
    setCompanyFilter('ALL');
    setTypeFilter('ALL');
    setBillingFilter('ALL');
    setStatusFilter('ALL');
    setStateFilter('ALL');
    setStageFilter('ALL');
    setReportCurrentPage(1);
  };

  const activeReportFilterCount = useMemo(() => {
    let count = 0;
    if (searchTerm) count++;
    if (companyFilter !== 'ALL') count++;
    if (typeFilter !== 'ALL') count++;
    if (billingFilter !== 'ALL') count++;
    if (statusFilter !== 'ALL') count++;
    if (stateFilter !== 'ALL') count++;
    if (stageFilter !== 'ALL') count++;
    return count;
  }, [searchTerm, companyFilter, typeFilter, billingFilter, statusFilter, stateFilter, stageFilter]);

  // Unique States list for filter dropdown (Combines DB records + Standard Indian States)
  const availableReportStates = useMemo(() => {
    const fromParties = parties.map(p => p.state_name).filter(Boolean);
    const fromS00 = transferredLeads.map(l => l.state_name || l.state).filter(Boolean);
    const combined = Array.from(new Set([...fromParties, ...fromS00, ...ALL_INDIAN_STATES])).sort();
    return combined;
  }, [parties, transferredLeads]);

  // State-Dependent Districts list for shared stage filters (All Party Stage, S00, S01-S08)
  const availableStageDistricts = useMemo(() => {
    if (sharedStageStateFilter === 'ALL') return [];
    const targetLower = sharedStageStateFilter.trim().toLowerCase();
    const matchedKey = Object.keys(INDIAN_STATE_DISTRICTS).find(k => k.toLowerCase() === targetLower);
    const staticDists = matchedKey ? (INDIAN_STATE_DISTRICTS[matchedKey] || []) : [];
    const fromParties = parties
      .filter(p => (p.state_name || '').trim().toLowerCase() === targetLower)
      .map(p => (p.district_name || '').trim())
      .filter(Boolean);
    const fromS00 = transferredLeads
      .filter(l => (l.state_name || l.state || '').trim().toLowerCase() === targetLower)
      .map(l => (l.district_name || '').trim())
      .filter(Boolean);
    return Array.from(new Set([...staticDists, ...fromParties, ...fromS00])).sort();
  }, [sharedStageStateFilter, parties, transferredLeads]);

  // Channel Tiers list for shared stage filters
  const availableStageTiers = useMemo(() => {
    const base = ['Distributor', 'Dealer', 'Sub-Dealer'];
    const extras = Array.from(new Set([
      ...parties.map(p => (p.party_type || '').trim()),
      ...transferredLeads.map(l => (l.party_type || '').trim())
    ].filter(t => t && !base.includes(t)))).sort();
    return [...base, ...extras];
  }, [parties, transferredLeads]);

  // Stage Verification and Gate Status Inspector
  const getStageApprovalStatus = useCallback((party) => {
    if (!party) return { s00: false, s01: false, s02: false, s03: false, s04: false, tier: false, s05: false, s06: false, s07: false, s08: false };
    const pId = party.id;
    const local = stageConfirmedMap[pId] || {};
    const metaStages = party.meta_stages || party.meta?.stages || {};

    const isDist = party.party_type === 'Distributor';
    const isDealer = party.party_type === 'Dealer';
    const isSubDealer = party.party_type === 'Sub-Dealer';

    // If partner is already Active in DB or final_status is Active, all stages are verified
    const isPartyActive = party.party_status === 'Active' || party.final_status === 'Active';

    // Check stage hierarchy in onboarding_stage
    const STAGE_ORDER = [
      'S00_Party_Entry',
      'S01_Registration',
      'S02_Party_Classification',
      'S03_Dealer_Distributor_Mapping',
      'S04_KYC_Commercial_Verification',
      'S05_Product_Authorization',
      'S06_Territory_Allocation',
      'S07_Employee_Assignment',
      'S08_Party_Activation'
    ];
    const currentStageIdx = STAGE_ORDER.indexOf(party.onboarding_stage);

    // 1. S00 Approval: Lead handoff confirmed into Party Master (not stuck in S00 queue)
    const isUnconfirmedLeadInS00 = Boolean(
      party.source_lead_id && (
        party.party_status === 'Draft_From_Lead' || 
        party.party_status === 'Pending Confirmation' ||
        party.onboarding_stage === 'S00_Party_Entry' ||
        party.workflow_status === 'S00_TRANSFERRED'
      ) && !local.s00 && !metaStages.s00
    );

    const s00Approved = !isUnconfirmedLeadInS00 && Boolean(
      isPartyActive ||
      local.s00 ||
      metaStages.s00 ||
      currentStageIdx >= 1 ||
      (party.workflow_status && !party.workflow_status.includes('S00')) ||
      !party.source_lead_id
    );

    // 2. S01 Approval: Party Master Creation verified (legal details, GST, PAN, primary contacts)
    const s01Approved = s00Approved && Boolean(
      isPartyActive ||
      local.s01 ||
      metaStages.s01 ||
      currentStageIdx >= 2 ||
      party.workflow_status === 'S01_Approved' ||
      party.workflow_status?.includes('S02') ||
      party.workflow_status?.includes('S03') ||
      party.workflow_status?.includes('S04') ||
      party.workflow_status?.includes('S05') ||
      party.workflow_status?.includes('S06') ||
      party.workflow_status?.includes('S07') ||
      (['S02_Party_Classification', 'S03_Dealer_Distributor_Mapping', 'S04_KYC_Commercial_Verification', 'S05_Product_Authorization', 'S06_Territory_Allocation', 'S07_Employee_Assignment', 'S08_Party_Activation'].includes(party.onboarding_stage))
    );

    // 3. Tier Approvals (S02 for Dist, S03 for Dealer, S04 for Sub-Dealer)
    const s02Approved = s01Approved && (isDist ? Boolean(
      isPartyActive ||
      local.s02 ||
      metaStages.s02 ||
      currentStageIdx >= 4 ||
      party.workflow_status?.includes('S02_Completed') ||
      party.workflow_status?.includes('S04') ||
      party.workflow_status?.includes('S05') ||
      party.workflow_status?.includes('S06') ||
      party.workflow_status?.includes('S07') ||
      (['S04_KYC_Commercial_Verification', 'S05_Product_Authorization', 'S06_Territory_Allocation', 'S07_Employee_Assignment', 'S08_Party_Activation'].includes(party.onboarding_stage)) ||
      (party.zone && (party.state_name || party.state))
    ) : true);

    const s03Approved = s01Approved && (isDealer ? Boolean(
      isPartyActive ||
      local.s03 ||
      metaStages.s03 ||
      currentStageIdx >= 4 ||
      party.workflow_status?.includes('S03_Completed') ||
      party.workflow_status?.includes('S04') ||
      party.workflow_status?.includes('S05') ||
      party.workflow_status?.includes('S06') ||
      party.workflow_status?.includes('S07') ||
      (['S04_KYC_Commercial_Verification', 'S05_Product_Authorization', 'S06_Territory_Allocation', 'S07_Employee_Assignment', 'S08_Party_Activation'].includes(party.onboarding_stage)) ||
      Boolean(party.parent_distributor_id)
    ) : true);

    const s04Approved = s01Approved && (isSubDealer ? Boolean(
      isPartyActive ||
      local.s04 ||
      metaStages.s04 ||
      currentStageIdx >= 4 ||
      party.workflow_status?.includes('S04_Completed') ||
      party.workflow_status?.includes('S05') ||
      party.workflow_status?.includes('S06') ||
      party.workflow_status?.includes('S07') ||
      (['S04_KYC_Commercial_Verification', 'S05_Product_Authorization', 'S06_Territory_Allocation', 'S07_Employee_Assignment', 'S08_Party_Activation'].includes(party.onboarding_stage)) ||
      Boolean(party.parent_dealer_id)
    ) : true);

    const tierApproved = s01Approved && (isDist ? s02Approved : (isDealer ? s03Approved : s04Approved));

    // 4. S05 Approval: Commercial Security Details & Billing Route
    const s05Approved = tierApproved && Boolean(
      isPartyActive ||
      local.s05 ||
      metaStages.s05 ||
      currentStageIdx >= 5 ||
      party.commercial_status === 'Completed' ||
      party.workflow_status?.includes('S05_Completed') ||
      party.workflow_status?.includes('S06') ||
      party.workflow_status?.includes('S07') ||
      (['S05_Product_Authorization', 'S06_Territory_Allocation', 'S07_Employee_Assignment', 'S08_Party_Activation'].includes(party.onboarding_stage)) ||
      (party.party_commercial_terms && party.party_commercial_terms.length > 0 && party.billing_route_type)
    );

    // 5. S06 Approval: Product Authorization & Territory Allocation
    const s06Approved = s05Approved && Boolean(
      isPartyActive ||
      local.s06 ||
      metaStages.s06 ||
      currentStageIdx >= 7 ||
      party.workflow_status?.includes('S06_Completed') ||
      party.workflow_status?.includes('S07') ||
      (['S06_Territory_Allocation', 'S07_Employee_Assignment', 'S08_Party_Activation'].includes(party.onboarding_stage)) ||
      ((party.product_authorizations && party.product_authorizations.length > 0) && (party.territory_allocations && party.territory_allocations.length > 0))
    );

    // 6. S07 Approval: Sales Team Assignment
    const s07Approved = s06Approved && Boolean(
      isPartyActive ||
      local.s07 ||
      metaStages.s07 ||
      currentStageIdx >= 8 ||
      party.workflow_status?.includes('S07_Completed') ||
      (['S07_Employee_Assignment', 'S08_Party_Activation'].includes(party.onboarding_stage)) ||
      (party.team_assignments && party.team_assignments.length > 0)
    );

    // 7. S08 Approval: Partner Activation
    const s08Approved = s07Approved && Boolean(
      isPartyActive ||
      local.s08 ||
      metaStages.s08 ||
      ['Active', 'Inactive', 'Hold', 'Payment Issues'].includes(party.party_status) ||
      ['Active', 'Inactive', 'Hold', 'Payment Issues'].includes(party.final_status)
    );

    return {
      s00: s00Approved,
      s01: s01Approved,
      s02: s02Approved,
      s03: s03Approved,
      s04: s04Approved,
      tier: tierApproved,
      s05: s05Approved,
      s06: s06Approved,
      s07: s07Approved,
      s08: s08Approved
    };
  }, [stageConfirmedMap]);

  // Determine next pending stage requiring attention
  const getNextPendingStage = useCallback((party) => {
    if (!party) return 's01';
    const app = getStageApprovalStatus(party);
    if (!app.s01) return 's01';
    if (party.party_type === 'Distributor' && !app.s02) return 's02';
    if (party.party_type === 'Dealer' && !app.s03) return 's03';
    if (party.party_type === 'Sub-Dealer' && !app.s04) return 's04';
    if (!app.s05) return 's05';
    if (!app.s06) return 's06';
    if (!app.s07) return 's07';
    if (!app.s08) return 's08';
    return 's08';
  }, [getStageApprovalStatus]);

  // Stage Badge Configuration for Table Rows
  const getStageBadgeInfo = useCallback((party) => {
    if (!party) return { label: 'S01 Registration', color: '#38bdf8', bg: 'rgba(56,189,248,0.15)' };
    const app = getStageApprovalStatus(party);
    if (app.s08 || party.final_status === 'Active' || party.party_status === 'Active') {
      return { label: 'S08 Verified Active', color: '#10b981', bg: 'rgba(16,185,129,0.15)' };
    }
    if (!app.s01) return { label: 'S01 Profile Pending', color: '#38bdf8', bg: 'rgba(56,189,248,0.15)' };
    if (party.party_type === 'Distributor' && !app.s02) return { label: 'S02 Hub Config Pending', color: '#60a5fa', bg: 'rgba(96,165,250,0.15)' };
    if (party.party_type === 'Dealer' && !app.s03) return { label: 'S03 Parent DIS Pending', color: '#f59e0b', bg: 'rgba(245,158,11,0.15)' };
    if (party.party_type === 'Sub-Dealer' && !app.s04) return { label: 'S04 Parent DLR Pending', color: '#f59e0b', bg: 'rgba(245,158,11,0.15)' };
    if (!app.s05) return { label: 'S05 Commercial Terms', color: '#f59e0b', bg: 'rgba(245,158,11,0.15)' };
    if (!app.s06) return { label: 'S06 Territory & Products', color: '#38bdf8', bg: 'rgba(56,189,248,0.15)' };
    if (!app.s07) return { label: 'S07 Team Mapping', color: '#a78bfa', bg: 'rgba(167,139,250,0.15)' };
    return { label: 'S08 Activation Desk', color: '#10b981', bg: 'rgba(16,185,129,0.15)' };
  }, [getStageApprovalStatus]);

  // 2-Tier B2B Operational Status Badge Renderer
  const renderOperationalStatusBadge = useCallback((party) => {
    if (!party) return null;
    const isUnconfirmedHandoff = party.party_status === 'Draft_From_Lead' || party.onboarding_stage === 'S00_Party_Entry';
    if (isUnconfirmedHandoff) {
      return (
        <span className="inline-flex items-center gap-1 text-[11.5px] font-bold px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-dashed border-amber-500 whitespace-nowrap">
          ⚡ Pending Transfer
        </span>
      );
    }

    const rawStatus = party.activation_status || party.operational_status?.status || party.party_status || party.final_status || 'Draft';
    const substage = party.activation_substage || party.operational_status?.substage || '';

    const statusConfig = B2B_OPERATIONAL_STATUSES?.find(s => s.id === rawStatus) || {
      id: rawStatus,
      label: rawStatus === 'Active' ? '🟢 Active' : (rawStatus === 'Draft' ? '📝 Draft' : rawStatus),
      color: rawStatus === 'Active' ? '#16a34a' : (rawStatus === 'Draft' ? '#94a3b8' : '#d97706'),
      bg: rawStatus === 'Active' ? 'rgba(22, 163, 74, 0.15)' : 'rgba(100, 116, 139, 0.15)',
      border: rawStatus === 'Active' ? '#16a34a' : '#64748b'
    };

    return (
      <div className="flex flex-col items-center gap-0.5">
        <span
          className="inline-flex items-center gap-1 text-[11.5px] font-extrabold px-2 py-0.5 rounded-[5px] border border-solid whitespace-nowrap"
          style={{
            background: statusConfig.bg,
            color: statusConfig.color,
            borderColor: statusConfig.border
          }}
        >
          {statusConfig.label}
        </span>
        {substage && (
          <span
            className="text-[10.5px] font-bold px-1.5 py-px rounded-[3px] bg-raised text-muted border border-solid border-line max-w-[130px] overflow-hidden text-ellipsis whitespace-nowrap"
            title={substage}
          >
            {substage}
          </span>
        )}
      </div>
    );
  }, []);

  // Stage counts for All Party Stage quick filter pills (aligned with Party Master Report)
  const stageCounts = useMemo(() => {
    const s00 = transferredLeads.filter(l => l.transfer_status === 'PENDING_CONFIRMATION').length;
    let s01 = 0, s02 = 0, s03 = 0, s04 = 0, s05 = 0, s06 = 0, s07 = 0, s08 = 0, onboardedTotal = 0;

    parties.forEach(p => {
      const isUnconfirmedHandoff = p.party_status === 'Draft_From_Lead' || p.onboarding_stage === 'S00_Party_Entry';
      if (isUnconfirmedHandoff) return;

      onboardedTotal++;
      const nextStage = getNextPendingStage(p);
      const isActive = p.final_status === 'Active' || p.party_status === 'Active';
      if (isActive) {
        s08++;
      } else if (nextStage === 's01') {
        s01++;
      } else if (nextStage === 's02') {
        s02++;
      } else if (nextStage === 's03') {
        s03++;
      } else if (nextStage === 's04') {
        s04++;
      } else if (nextStage === 's05') {
        s05++;
      } else if (nextStage === 's06') {
        s06++;
      } else if (nextStage === 's07') {
        s07++;
      } else {
        s08++;
      }
    });

    return {
      all: onboardedTotal,
      s00,
      s01,
      s02,
      s03,
      s04,
      s05,
      s06,
      s07,
      s08
    };
  }, [parties, transferredLeads, getNextPendingStage]);

  // All Party Stage filtering (aligned with Party Master Report; S00 leads live in S00 Transferred tab)
  const filteredAllStageParties = useMemo(() => {
    return parties.filter(p => {
      const isUnconfirmedHandoff = p.party_status === 'Draft_From_Lead' || p.onboarding_stage === 'S00_Party_Entry';
      if (isUnconfirmedHandoff) return false;

      // Stage filter
      if (allStageFilter !== 'ALL') {
        const nextStage = getNextPendingStage(p);
        const isActive = p.final_status === 'Active' || p.party_status === 'Active';
        if (allStageFilter === 'S08' && !isActive) return false;
        if (allStageFilter === 'S01' && (isActive || nextStage !== 's01')) return false;
        if (allStageFilter === 'S02' && (isActive || nextStage !== 's02')) return false;
        if (allStageFilter === 'S03' && (isActive || nextStage !== 's03')) return false;
        if (allStageFilter === 'S04' && (isActive || nextStage !== 's04')) return false;
        if (allStageFilter === 'S05' && (isActive || nextStage !== 's05')) return false;
        if (allStageFilter === 'S06' && (isActive || nextStage !== 's06')) return false;
        if (allStageFilter === 'S07' && (isActive || nextStage !== 's07')) return false;
      }

      // Tier filter
      if (allStageTierFilter !== 'ALL' && p.party_type !== allStageTierFilter) return false;

      // Company / Branch filter (unified with S01-S08 UniversalBranchSelect)
      if (allStageCompanyFilter !== 'ALL') {
        const rawCodeBranch = (p.party_universal_code || '').split('-')[1];
        const partyComp = p.our_company || rawCodeBranch || 'NSMLR';
        if (!matchesCompanyToken(partyComp, expandCompanyAliases(allStageCompanyFilter))) return false;
      }

      // State filter
      if (allStageStateFilter !== 'ALL' && (p.state_name || '').trim().toLowerCase() !== allStageStateFilter.trim().toLowerCase()) return false;

      // State-Dependent District filter
      if (allStageStateFilter !== 'ALL' && allStageDistrictFilter !== 'ALL' && (p.district_name || '').trim().toLowerCase() !== allStageDistrictFilter.trim().toLowerCase()) return false;

      // Status filter
      if (allStageStatusFilter !== 'ALL') {
        const isActive = p.final_status === 'Active' || p.party_status === 'Active';
        if (allStageStatusFilter === 'Active' && !isActive) return false;
        if (allStageStatusFilter === 'Draft' && isActive) return false;
      }

      // Search query
      if (!allStageSearch) return true;
      const term = allStageSearch.trim().toLowerCase();
      const code = (p.distributor_code || p.dealer_code || p.sub_dealer_code || p.party_universal_code || '').toLowerCase();
      const erpCode = (p.external_sap_code || p.meta?.external_sap_code || '').toLowerCase();
      const firm = (p.firm_name || '').toLowerCase();
      const legal = (p.legal_name || '').toLowerCase();
      const person = (p.contact_person_name_1 || p.owner_name || '').toLowerCase();
      const phone = extractAllPartyPhones(p).join(' ').toLowerCase();
      const dist = (p.district_name || '').toLowerCase();
      const state = (p.state_name || '').toLowerCase();

      return code.includes(term) || erpCode.includes(term) || firm.includes(term) || legal.includes(term) || person.includes(term) || phone.includes(term) || dist.includes(term) || state.includes(term);
    });
  }, [parties, allStageFilter, allStageTierFilter, allStageCompanyFilter, allStageStateFilter, allStageDistrictFilter, allStageStatusFilter, allStageSearch, getNextPendingStage]);

  const totalAllStageRecords = filteredAllStageParties.length;
  const effectiveAllStagePageSize = allStagePageSize === 'All' ? totalAllStageRecords : Number(allStagePageSize);
  const totalAllStagePages = effectiveAllStagePageSize > 0 ? Math.ceil(totalAllStageRecords / effectiveAllStagePageSize) : 1;
  const validAllStageCurrentPage = Math.min(Math.max(1, allStageCurrentPage), Math.max(1, totalAllStagePages));

  const paginatedAllStageParties = useMemo(() => {
    if (allStagePageSize === 'All') return filteredAllStageParties;
    const start = (validAllStageCurrentPage - 1) * effectiveAllStagePageSize;
    return filteredAllStageParties.slice(start, start + effectiveAllStagePageSize);
  }, [filteredAllStageParties, validAllStageCurrentPage, effectiveAllStagePageSize, allStagePageSize]);

  const isAllAllStageSelected = useMemo(() => {
    if (paginatedAllStageParties.length === 0) return false;
    return paginatedAllStageParties.every(p => selectedAllStageIds.includes(p.id));
  }, [paginatedAllStageParties, selectedAllStageIds]);

  const handleToggleSelectAllAllStage = () => {
    if (isAllAllStageSelected) {
      const pageIds = new Set(paginatedAllStageParties.map(p => p.id));
      setSelectedAllStageIds(prev => prev.filter(id => !pageIds.has(id)));
    } else {
      const pageIds = paginatedAllStageParties.map(p => p.id);
      setSelectedAllStageIds(prev => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const handleToggleSelectAllStageParty = (partyId) => {
    setSelectedAllStageIds(prev => {
      if (prev.includes(partyId)) {
        return prev.filter(id => id !== partyId);
      } else {
        return [...prev, partyId];
      }
    });
  };

  const handleResetAllStageFilters = () => {
    setAllStageSearch('');
    setAllStageFilter('ALL');
    setAllStageTierFilter('ALL');
    setAllStageCompanyFilter('ALL');
    setAllStageStateFilter('ALL');
    setAllStageDistrictFilter('ALL');
    setAllStageStatusFilter('ALL');
    setAllStageCurrentPage(1);
  };

  const allStageActiveFilterCount = useMemo(() => {
    let count = 0;
    if (allStageSearch) count++;
    if (allStageFilter !== 'ALL') count++;
    if (allStageTierFilter !== 'ALL') count++;
    if (allStageCompanyFilter !== 'ALL') count++;
    if (allStageStateFilter !== 'ALL') count++;
    if (allStageStateFilter !== 'ALL' && allStageDistrictFilter !== 'ALL') count++;
    if (allStageStatusFilter !== 'ALL') count++;
    return count;
  }, [allStageSearch, allStageFilter, allStageTierFilter, allStageCompanyFilter, allStageStateFilter, allStageDistrictFilter, allStageStatusFilter]);


  // Aggregate KPI Metrics for Summary Ribbon
  const reportMetrics = useMemo(() => {
    const total = filteredParties.length;
    let distCount = 0;
    let dealerCount = 0;
    let subDealerCount = 0;
    let activeCount = 0;
    let nstlCount = 0;
    let nsmlrCount = 0;
    let totalSecurityDeposit = 0;

    filteredParties.forEach(p => {
      if (p.party_type === 'Distributor') distCount++;
      else if (p.party_type === 'Dealer') dealerCount++;
      else if (p.party_type === 'Sub-Dealer') subDealerCount++;

      if (p.final_status === 'Active' || p.party_status === 'Active') {
        activeCount++;
      }

      const comp = (p.our_company === 'NSTL' || p.our_company === 'NSTLP') ? 'NSTLP' : (p.our_company || 'NSMLR');
      if (comp === 'NSTLP') nstlCount++;
      else nsmlrCount++;

      const secDep = Number(p.security_deposit_amount || p.party_commercial_terms?.[0]?.security_deposit_amount || 0);
      if (!isNaN(secDep) && secDep > 0) totalSecurityDeposit += secDep;
    });

    return {
      total,
      distCount,
      dealerCount,
      subDealerCount,
      activeCount,
      pendingCount: total - activeCount,
      nstlCount,
      nsmlrCount,
      totalSecurityDeposit
    };
  }, [filteredParties]);

  // Wizard Launch Handler
  const startNewPartyWizard = () => {
    setActivePartyId(null);
    setWizardParty(null);
    setWizardStep('S00');
    setS00ContactTab('biz');
    setS00Form({
      our_company: defaultCompanyToken || (isSwanWorkspace ? 'NSMLR' : ''),
      party_type: 'Dealer',
      firm_name: '',
      legal_name: '',
      constitution_type: 'PROPRIETORSHIP',
      external_sap_code: '',
      gstin: '',
      pan: '',
      address: '',
      state_name: 'Punjab',
      district_name: 'Amritsar',
      tehsil: '',
      block_name: '',
      city_village: '',
      sales_target_location_id: null,
      pincode: '',
      order_category: 'Rotavator',
      biz_contact_no_1: '',
      biz_contact_no_2: '',
      biz_alt_no_1: '',
      biz_alt_no_2: '',
      biz_email_1: '',
      biz_email_2: '',
      biz_alt_email_1: '',
      biz_alt_email_2: '',
      contact_person_name_1: '',
      contact_mobile_1_1: '',
      contact_mobile_1_2: '',
      contact_alt_mobile_1_1: '',
      contact_alt_mobile_1_2: '',
      contact_email_1_2: '',
      contact_alt_email_1_1: '',
      contact_person_name_2: '',
      contact_mobile_2_1: '',
      contact_mobile_2_2: '',
      contact_alt_mobile_2_1: '',
      contact_alt_mobile_2_2: '',
      contact_email_2_2: '',
      contact_alt_email_2_1: '',
      contact_person_name_3: '',
      contact_mobile_3_1: '',
      contact_mobile_3_2: '',
      contact_alt_mobile_3_1: '',
      contact_alt_mobile_3_2: '',
      contact_email_3_1: '',
      contact_email_3_2: '',
      contact_alt_email_3_1: ''
    });
    setS06ProductCategory('Both');
    setS05SelectedProducts(['ROTAVATOR', 'SPARE_PARTS']);
    switchTab('s01', true);
    setIsStageModalOpen(true);
    setShowWizard(false);
  };

  const resumeWizard = (party, targetTab = null) => {
    if (!party) return;
    setActivePartyId(party.id);
    setWizardParty(party);
    const step = party.next_step?.split('_')[0] || 'S00';

    if (party.party_type === 'Dealer' && party.parent_distributor_id) {
      setS02DealerForm(prev => ({
        ...prev,
        parent_distributor_id: party.parent_distributor_id,
        showroom_area_sqft: party.showroom_area_sqft || 2500,
        dealership_type: party.dealership_type || 'EXCLUSIVE_SWAN'
      }));
    }

    if (party.party_type === 'Sub-Dealer' && party.parent_dealer_id) {
      setS03SubDealerForm(prev => ({
        ...prev,
        parent_dealer_id: party.parent_dealer_id
      }));
    }

    const lead = party.lead || {};
    const st = party.state_name || party.state || lead.state_name || lead.state;
    const dist = party.district_name || party.district || lead.district_name || lead.district;

    setS00Form(prev => ({
      ...prev,
      our_company: party.our_company || party.meta?.our_company || lead.our_company || 'NSMLR',
      party_type: party.party_type || (lead.business_type?.toLowerCase().includes('distributor') ? 'Distributor' : lead.business_type?.toLowerCase().includes('sub') ? 'Sub-Dealer' : 'Dealer'),
      firm_name: party.firm_name || lead.company || lead.name || '',
      legal_name: party.legal_name || lead.company || lead.name || '',
      constitution_type: party.constitution_type || 'PROPRIETORSHIP',
      external_sap_code: party.external_sap_code || party.meta?.external_sap_code || party.meta?.custom_party_code || '',
      gstin: party.gstin || lead.business_gst || lead.gstin || '',
      pan: party.pan || lead.pan || '',
      address: party.address || lead.address || '',
      state_name: st || 'Punjab',
      district_name: dist || 'Amritsar',
      tehsil: party.tehsil || lead.tehsil_name || lead.tehsil || '',
      block_name: party.block_name || lead.block_name || '',
      city_village: party.city_village || lead.city_name || lead.city || '',
      sales_target_location_id: party.sales_target_location_id || lead.sales_target_location_id || null,
      pincode: party.pincode || lead.pin_code || lead.pincode || '',
      order_category: party.order_category || lead.requirement || 'Rotavator',
      biz_contact_no_1: party.biz_contact_no_1 || party.meta?.biz_contact_no_1 || party.primary_mobile || lead.business_contact_1 || lead.phone || '',
      biz_contact_no_2: party.biz_contact_no_2 || party.meta?.biz_contact_no_2 || lead.business_contact_2 || '',
      biz_alt_no_1: party.biz_alt_no_1 || party.meta?.biz_alt_no_1 || lead.business_alt_1 || '',
      biz_alt_no_2: party.biz_alt_no_2 || party.meta?.biz_alt_no_2 || lead.business_alt_2 || '',
      biz_email_1: party.biz_email_1 || party.meta?.biz_email_1 || party.official_email || lead.business_email_1 || lead.email || '',
      biz_email_2: party.biz_email_2 || party.meta?.biz_email_2 || lead.business_email_2 || '',
      biz_alt_email_1: party.biz_alt_email_1 || party.meta?.biz_alt_email_1 || lead.business_alt_email_1 || '',
      biz_alt_email_2: party.biz_alt_email_2 || party.meta?.biz_alt_email_2 || lead.business_alt_email_2 || '',
      contact_person_name_1: party.contact_person_name_1 || party.meta?.contact_person_name_1 || party.contact_person || party.owner_name || lead.name || lead.cp1_name || '',
      contact_mobile_1_1: party.contact_mobile_1_1 || party.meta?.contact_mobile_1_1 || party.primary_mobile || lead.phone || lead.cp1_mobile_1 || '',
      contact_mobile_1_2: party.contact_mobile_1_2 || party.meta?.contact_mobile_1_2 || lead.cp1_mobile_2 || '',
      contact_alt_mobile_1_1: party.contact_alt_mobile_1_1 || party.meta?.contact_alt_mobile_1_1 || lead.cp1_alt_1 || '',
      contact_alt_mobile_1_2: party.contact_alt_mobile_1_2 || party.meta?.contact_alt_mobile_1_2 || lead.cp1_alt_2 || '',
      contact_email_1_2: party.contact_email_1_2 || party.meta?.contact_email_1_2 || party.official_email || lead.email || lead.cp1_email_2 || '',
      contact_alt_email_1_1: party.contact_alt_email_1_1 || party.meta?.contact_alt_email_1_1 || lead.cp1_alt_1 || '',
      contact_person_name_2: party.contact_person_name_2 || party.meta?.contact_person_name_2 || lead.cp2_name || '',
      contact_mobile_2_1: party.contact_mobile_2_1 || party.meta?.contact_mobile_2_1 || lead.cp2_mobile_1 || '',
      contact_mobile_2_2: party.contact_mobile_2_2 || party.meta?.contact_mobile_2_2 || lead.cp2_mobile_2 || '',
      contact_alt_mobile_2_1: party.contact_alt_mobile_2_1 || party.meta?.contact_alt_mobile_2_1 || lead.cp2_alt_1 || '',
      contact_alt_mobile_2_2: party.contact_alt_mobile_2_2 || party.meta?.contact_alt_mobile_2_2 || lead.cp2_alt_2 || '',
      contact_email_2_2: party.contact_email_2_2 || party.meta?.contact_email_2_2 || lead.cp2_email_2 || '',
      contact_alt_email_2_1: party.contact_alt_email_2_1 || party.meta?.contact_alt_email_2_1 || lead.cp2_email_1 || '',
      contact_person_name_3: party.contact_person_name_3 || party.meta?.contact_person_name_3 || lead.cp3_name || '',
      contact_mobile_3_1: party.contact_mobile_3_1 || party.meta?.contact_mobile_3_1 || lead.cp3_mobile_1 || '',
      contact_mobile_3_2: party.contact_mobile_3_2 || party.meta?.contact_mobile_3_2 || lead.cp3_mobile_2 || '',
      contact_alt_mobile_3_1: party.contact_alt_mobile_3_1 || party.meta?.contact_alt_mobile_3_1 || lead.cp3_alt_1 || '',
      contact_alt_mobile_3_2: party.contact_alt_mobile_3_2 || party.meta?.contact_alt_mobile_3_2 || lead.cp3_alt_2 || '',
      contact_email_3_1: party.contact_email_3_1 || party.meta?.contact_email_3_1 || lead.cp3_email_1 || '',
      contact_email_3_2: party.contact_email_3_2 || party.meta?.contact_email_3_2 || lead.cp3_email_2 || '',
      contact_alt_email_3_1: party.contact_alt_email_3_1 || party.meta?.contact_alt_email_3_1 || lead.cp3_email_2 || ''
    }));

    const commTerms = (party.party_commercial_terms && party.party_commercial_terms[0]) || {};
    setS04CommForm(prev => ({
      ...prev,
      billing_route_type: party.billing_route_type || prev.billing_route_type || 'DIRECT_COMPANY_BILLING',
      security_deposit_amount: party.security_deposit_amount ?? commTerms.security_deposit_amount ?? prev.security_deposit_amount,
      credit_limit: party.credit_limit ?? commTerms.credit_limit ?? prev.credit_limit,
      credit_days: party.credit_days ?? commTerms.credit_days ?? prev.credit_days,
      security_deposit_date: party.security_deposit_date || party.meta?.security_deposit_date || prev.security_deposit_date,
      security_mode: party.security_mode || party.meta?.security_mode || prev.security_mode,
      receipt_no: party.receipt_no || party.meta?.receipt_no || prev.receipt_no,
      distributor_commission_percent: party.distributor_commission_percent ?? party.meta?.distributor_commission_percent ?? prev.distributor_commission_percent,
      billing_first_date: party.billing_first_date || party.meta?.billing_first_date || '',
      billing_first_amount: party.billing_first_amount ?? party.meta?.billing_first_amount ?? '',
      billing_first_status: party.billing_first_status || party.meta?.billing_first_status || 'Pending'
    }));

    const rawDistricts = party.assigned_districts || party.headquarter_districts || party.meta?.assigned_districts || party.meta?.headquarter_districts || party.district_name || '';
    const parsedDistricts = Array.isArray(rawDistricts)
      ? rawDistricts
      : (typeof rawDistricts === 'string' && rawDistricts ? rawDistricts.split(',').map(s => s.trim()).filter(Boolean) : []);

    setS01DistForm(prev => ({
      ...prev,
      zone: party.zone || prev.zone || 'North Zone',
      state: party.state_name || prev.state || 'Punjab',
      district: Array.isArray(rawDistricts) ? rawDistricts.join(', ') : (rawDistricts || prev.district || ''),
      districts: parsedDistricts.length > 0 ? parsedDistricts : (prev.districts || [])
    }));
    const resolvedStatus = party.activation_status || party.operational_status?.status || party.party_status || party.final_status || 'Active';
    setS08ActivationStatus(resolvedStatus);
    const resolvedSub = party.activation_substage || party.operational_status?.substage || '';
    const defSub = B2B_OPERATIONAL_STATUSES?.find(s => s.id === resolvedStatus)?.defaultSubStage || '';
    setS08SubStage(resolvedSub || defSub || 'Regular (Credit Allowed)');
    if (party.activation_remarks || party.remarks) {
      setS08Remarks(party.activation_remarks || party.remarks);
    }
    if (party.product_authorizations && party.product_authorizations.length > 0) {
      const pNames = party.product_authorizations.map(p => p.product_name || p.order_category);
      setS05SelectedProducts(pNames);
      const savedCat = party.product_category || party.product_authorizations[0]?.product_category;
      if (savedCat && ['Implement', 'Spare Part', 'Both'].includes(savedCat)) {
        setS06ProductCategory(savedCat);
      } else {
        const hasSpares = pNames.includes('SPARE_PARTS');
        const hasImplements = pNames.some(x => x !== 'SPARE_PARTS');
        if (hasSpares && hasImplements) setS06ProductCategory('Both');
        else if (hasSpares) setS06ProductCategory('Spare Part');
        else setS06ProductCategory('Implement');
      }
    } else {
      setS06ProductCategory(party.product_category || 'Both');
    }
    if (party.team_assignments && party.team_assignments.length > 0) {
      const newTeamMap = {
        NSM: [],
        RSM: [],
        ASM: [],
        'Sales Executive': [],
        Telecaller: [],
        'Sales Coordinator': [],
        CRM: [],
        'Service Person': []
      };
      party.team_assignments.forEach(a => {
        const roleKey = a.role_in_party;
        if (!newTeamMap[roleKey]) {
          newTeamMap[roleKey] = [];
        }
        if (a.employee_name && !newTeamMap[roleKey].includes(a.employee_name)) {
          newTeamMap[roleKey].push(a.employee_name);
        }
      });
      setS06TeamMap(newTeamMap);
    } else {
      setS06TeamMap({
        NSM: [],
        RSM: [],
        ASM: [],
        'Sales Executive': [],
        Telecaller: [],
        'Sales Coordinator': [],
        CRM: [],
        'Service Person': []
      });
    }

    if (party.territory_allocations && party.territory_allocations.length > 0) {
      const terr = party.territory_allocations[0];
      setS05TerritoryForm(prev => ({
        ...prev,
        zone: terr.zone || party.zone || prev.zone,
        state: terr.state || party.state_name || prev.state,
        district: terr.district || party.district_name || prev.district,
        tehsil_area: terr.tehsil_area || prev.tehsil_area,
        market_coverage_chips: Array.isArray(terr.market_coverage_area) ? terr.market_coverage_area : (typeof terr.market_coverage_area === 'string' && terr.market_coverage_area ? terr.market_coverage_area.split(',').map(s => s.trim()) : prev.market_coverage_chips),
        territory_type: terr.territory_type || prev.territory_type
      }));
    } else if (party.state_name) {
      setS05TerritoryForm(prev => ({
        ...prev,
        zone: party.zone || prev.zone,
        state: party.state_name,
        district: party.district_name || '',
        tehsil_area: party.tehsil || prev.tehsil_area
      }));
    }

    if (st) {
      (async () => {
        try {
          const stObj = locationStates.find(s => (s.state_name || s.name || '').toLowerCase() === st.toLowerCase());
          const dbDists = await getDistrictsCentral(stObj?.id || null, st);
          if (dbDists && dbDists.length > 0) {
            const names = dbDists.map(d => d.district_name || d.name);
            setS00Districts(names);
            setS05Districts(names);
          }
        } catch (_) {}
      })();
    }
    const targetSubmenu = targetTab || getNextPendingStage(party);
    switchTab(targetSubmenu, true);
    setShowWizard(false);
    setIsStageModalOpen(true);
  };

  const stageFormRef = useRef(null);

  const handleSelectStageParty = (party) => {
    resumeWizard(party, activeTab);
    setIsStageModalOpen(true);
  };

  const handleDeleteParty = (party) => {
    if (!party) return;
    setDeleteConfirmParty(party);
  };

  const executeDeleteParty = async (party) => {
    if (!party?.id) return;
    setIsDeletingParty(true);
    try {
      const res = await deletePartyMaster(party.id, effectiveTenantId);
      if (!res.success) {
        setCenterAlert({
          isOpen: true,
          type: 'error',
          title: 'Deletion Blocked',
          message: res.error || 'Failed to delete party',
          subMessage: 'Please resolve linked child partners and try again.',
          confirmText: 'Dismiss'
        });
        return;
      }

      // Close confirmation dialog
      setDeleteConfirmParty(null);

      // Reset modal and active states if active party was deleted
      if (activePartyId === party.id || wizardParty?.id === party.id) {
        setActivePartyId(null);
        setWizardParty(null);
        setIsStageModalOpen(false);
      }

      await loadInitialData();
      await refreshTransferredLeads();

      setCenterAlert({
        isOpen: true,
        type: 'success',
        title: 'Party Deleted',
        message: res.message || `Party "${party.firm_name}" was successfully removed.`,
        partnerName: party.firm_name,
        partnerCode: party.party_universal_code || party.id,
        subMessage: party.source_lead_id ? 'The source lead in S08 has been safely reset to Pending Confirmation.' : '',
        confirmText: 'Done'
      });
    } catch (err) {
      console.error('Error deleting party:', err);
      setCenterAlert({
        isOpen: true,
        type: 'error',
        title: 'Unexpected Error',
        message: err.message || 'An error occurred while deleting the party',
        confirmText: 'Dismiss'
      });
    } finally {
      setIsDeletingParty(false);
    }
  };

  // Wizard & Submenu Save Handlers with 3-Tier Mode: 'DRAFT' | 'PARTIAL' | 'CONFIRM'
  const handleS00Submit = async (e, mode = 'CONFIRM') => {
    e?.preventDefault?.();
    if (mode === 'CONFIRM' && !s00Form.firm_name?.trim()) {
      setCenterAlert({
        isOpen: true,
        type: 'warning',
        title: 'Firm Name Required',
        message: 'Please provide Firm / Trade Name to confirm S01 Stage!'
      });
      return;
    }

    try {
      const primaryPhone = s00Form.biz_contact_no_1 || s00Form.contact_mobile_1_1 || '0000000000';
      const owner = s00Form.contact_person_name_1 || s00Form.firm_name || 'Owner';

      const payload = {
        ...s00Form,
        primary_mobile: primaryPhone,
        owner_name: owner,
        contact_person: s00Form.contact_person_name_1,
        workflow_status: mode === 'CONFIRM' ? 'S01_Approved' : (mode === 'PARTIAL' ? 'S01_Partial' : 'S01_Draft')
      };

      let partyId = activePartyId;
      let partyObj = null;

      const response = await fetch('/api/party/s01', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          partyId: partyId || null,
          payload,
          tenantId: effectiveTenantId,
          userName: effectiveUserName,
          mode
        })
      });

      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result?.success || !result?.party) {
        throw new Error(result?.error || `Failed to save S01 registration (HTTP ${response.status})`);
      }

      partyObj = result.party;
      if (!partyId) {
        partyId = partyObj.id;
        setActivePartyId(partyId);
      }

      setWizardParty(partyObj);
      try {
        await loadInitialData();
      } catch (refreshErr) {
        console.warn('[PartyMaster S01] Saved successfully, background list refresh skipped:', refreshErr?.message);
      }

      const stageVal = mode === 'DRAFT' ? 'DRAFT' : (mode === 'PARTIAL' ? 'PARTIAL' : true);
      setStageConfirmedMap(prev => ({
        ...prev,
        [partyId]: { ...(prev[partyId] || {}), s01: stageVal }
      }));

      setIsStageModalOpen(false);
      setActivePartyId(null);
      setWizardParty(null);
    } catch (err) {
      setCenterAlert({
        isOpen: true,
        type: 'error',
        title: 'S01 Registration Error',
        message: err.message
      });
    }
  };

  const handleS01DistSubmit = async (e, mode = 'CONFIRM') => {
    e?.preventDefault?.();
    try {
      const distChips = Array.isArray(s01DistForm.districts) && s01DistForm.districts.length > 0
        ? s01DistForm.districts
        : (s01DistForm.district ? (typeof s01DistForm.district === 'string' ? s01DistForm.district.split(',').map(s => s.trim()).filter(Boolean) : []) : []);
      const distString = distChips.join(', ');

      await updatePartyStep(activePartyId, 'S01_Distributor_Registration', {
        zone: s01DistForm.zone,
        state: s01DistForm.state,
        district: distString,
        district_name: distString,
        assigned_districts: distChips,
        headquarter_districts: distChips,
        workflow_status: mode === 'CONFIRM' ? 'S02_Completed' : (mode === 'PARTIAL' ? 'S02_Partial' : 'S02_Draft'),
        next_step: 'S04_Commercial'
      }, effectiveTenantId, effectiveUserName, mode);
      await loadInitialData();

      const stageVal = mode === 'DRAFT' ? 'DRAFT' : (mode === 'PARTIAL' ? 'PARTIAL' : true);
      setStageConfirmedMap(prev => ({
        ...prev,
        [activePartyId]: { ...(prev[activePartyId] || {}), s02: stageVal }
      }));
      setIsStageModalOpen(false);
      setActivePartyId(null);
      setWizardParty(null);
    } catch (err) {
      setCenterAlert({
        isOpen: true,
        type: 'error',
        title: 'S02 Distributor Error',
        message: err.message
      });
    }
  };

  const handleS02DealerSubmit = async (e, mode = 'CONFIRM') => {
    e?.preventDefault?.();
    if (mode === 'CONFIRM' && !s02DealerForm.parent_distributor_id) {
      setCenterAlert({
        isOpen: true,
        type: 'warning',
        title: 'Parent Distributor Required',
        message: 'CRITICAL RULE: Dealer must belong to an Active Parent Distributor!'
      });
      return;
    }
    try {
      await updatePartyStep(activePartyId, 'S02_Dealer_Registration', {
        parent_distributor_id: s02DealerForm.parent_distributor_id,
        dealership_type: s02DealerForm.dealership_type,
        showroom_area_sqft: s02DealerForm.showroom_area_sqft,
        workflow_status: mode === 'CONFIRM' ? 'S03_Completed' : (mode === 'PARTIAL' ? 'S03_Partial' : 'S03_Draft'),
        next_step: 'S04_Commercial'
      }, effectiveTenantId, effectiveUserName, mode);
      await loadInitialData();

      const stageVal = mode === 'DRAFT' ? 'DRAFT' : (mode === 'PARTIAL' ? 'PARTIAL' : true);
      setStageConfirmedMap(prev => ({
        ...prev,
        [activePartyId]: { ...(prev[activePartyId] || {}), s03: stageVal }
      }));
      setIsStageModalOpen(false);
      setActivePartyId(null);
      setWizardParty(null);
    } catch (err) {
      setCenterAlert({
        isOpen: true,
        type: 'error',
        title: 'S03 Dealer Error',
        message: err.message
      });
    }
  };

  const handleS03SubDealerSubmit = async (e, mode = 'CONFIRM') => {
    e?.preventDefault?.();
    if (mode === 'CONFIRM' && !s03SubDealerForm.parent_dealer_id) {
      setCenterAlert({
        isOpen: true,
        type: 'warning',
        title: 'Parent Dealer Required',
        message: 'CRITICAL RULE: Sub-Dealer must belong to an Active Parent Dealer!'
      });
      return;
    }
    const selectedDealer = parties.find(p => p.id === s03SubDealerForm.parent_dealer_id);
    const derivedDistId = selectedDealer?.parent_distributor_id;

    try {
      await updatePartyStep(activePartyId, 'S03_Sub_Dealer_Registration', {
        parent_dealer_id: s03SubDealerForm.parent_dealer_id,
        parent_distributor_id: derivedDistId,
        workflow_status: mode === 'CONFIRM' ? 'S04_Completed' : (mode === 'PARTIAL' ? 'S04_Partial' : 'S04_Draft'),
        next_step: 'S04_Commercial'
      }, effectiveTenantId, effectiveUserName, mode);
      await loadInitialData();

      const stageVal = mode === 'DRAFT' ? 'DRAFT' : (mode === 'PARTIAL' ? 'PARTIAL' : true);
      setStageConfirmedMap(prev => ({
        ...prev,
        [activePartyId]: { ...(prev[activePartyId] || {}), s04: stageVal }
      }));
      setIsStageModalOpen(false);
      setActivePartyId(null);
      setWizardParty(null);
    } catch (err) {
      setCenterAlert({
        isOpen: true,
        type: 'error',
        title: 'S04 Sub-Dealer Error',
        message: err.message
      });
    }
  };

  const handleS04CommercialSubmit = async (e, mode = 'CONFIRM') => {
    e?.preventDefault?.();
    try {
      await updatePartyStep(activePartyId, 'S04_Commercial', {
        ...s04CommForm,
        commercial_status: mode === 'CONFIRM' ? 'Completed' : (mode === 'PARTIAL' ? 'Partial' : 'Draft'),
        workflow_status: mode === 'CONFIRM' ? 'S05_Completed' : (mode === 'PARTIAL' ? 'S05_Partial' : 'S05_Draft'),
        next_step: 'S05_Product_Authorization'
      }, effectiveTenantId, effectiveUserName, mode);
      await loadInitialData();

      const stageVal = mode === 'DRAFT' ? 'DRAFT' : (mode === 'PARTIAL' ? 'PARTIAL' : true);
      setStageConfirmedMap(prev => ({
        ...prev,
        [activePartyId]: { ...(prev[activePartyId] || {}), s05: stageVal }
      }));
      setIsStageModalOpen(false);
      setActivePartyId(null);
      setWizardParty(null);
    } catch (err) {
      setCenterAlert({
        isOpen: true,
        type: 'error',
        title: 'S05 Commercial Error',
        message: err.message
      });
    }
  };

  // Combined S06 Product Authorization & Territory Allocation Submit
  const handleS05CombinedSubmit = async (e, mode = 'CONFIRM') => {
    e?.preventDefault?.();
    if (mode === 'CONFIRM' && s05SelectedProducts.length === 0) {
      setCenterAlert({
        isOpen: true,
        type: 'warning',
        title: 'Product Required',
        message: 'At least one Product must be authorized for this party to confirm S06!'
      });
      return;
    }
    try {
      // 1. Save products
      const items = s05SelectedProducts.map(p => ({
        product_name: p,
        product_category: s06ProductCategory,
        order_category: s06ProductCategory === 'Spare Part' ? 'Spare Parts' : p,
        opening_stock_required: 1
      }));
      await saveProductAuthorizations(activePartyId, items, effectiveTenantId, effectiveUserName, mode);

      // 2. Save territory
      await saveTerritoryAllocation(activePartyId, {
        zone: s05TerritoryForm.zone,
        state: s05TerritoryForm.state,
        district: s05TerritoryForm.district,
        tehsil_area: s05TerritoryForm.tehsil_area,
        market_coverage_area: s05TerritoryForm.market_coverage_chips,
        territory_type: s05TerritoryForm.territory_type
      }, effectiveTenantId, effectiveUserName, mode);

      await updatePartyStep(activePartyId, 'S05_Product_Authorization_Territory', {
        state_name: s05TerritoryForm.state,
        district_name: s05TerritoryForm.district,
        product_category: s06ProductCategory,
        workflow_status: mode === 'CONFIRM' ? 'S06_Completed' : (mode === 'PARTIAL' ? 'S06_Partial' : 'S06_Draft'),
        next_step: 'S06_Team_Assignment'
      }, effectiveTenantId, effectiveUserName, mode);

      await loadInitialData();
      const stageVal = mode === 'DRAFT' ? 'DRAFT' : (mode === 'PARTIAL' ? 'PARTIAL' : true);
      setStageConfirmedMap(prev => ({
        ...prev,
        [activePartyId]: { ...(prev[activePartyId] || {}), s06: stageVal }
      }));
      setIsStageModalOpen(false);
      setActivePartyId(null);
      setWizardParty(null);
    } catch (err) {
      setCenterAlert({
        isOpen: true,
        type: 'error',
        title: 'S06 Product & Territory Error',
        message: err.message
      });
    }
  };

  const handleS06TeamSubmit = async (e, mode = 'CONFIRM') => {
    e?.preventDefault?.();
    try {
      const flatAssignments = [];
      Object.entries(s06TeamMap).forEach(([role, names]) => {
        names.forEach(empName => {
          const emp = employees.find(e => e.emp_name === empName);
          flatAssignments.push({
            role_in_party: role,
            employee_id: emp?.id || null,
            employee_name: empName,
            assignment_type: 'Primary'
          });
        });
      });

      await saveTeamAssignments(activePartyId, flatAssignments, effectiveTenantId, effectiveUserName, mode);
      await updatePartyStep(activePartyId, 'S06_Team_Assignment', {
        workflow_status: mode === 'CONFIRM' ? 'S07_Completed' : (mode === 'PARTIAL' ? 'S07_Partial' : 'S07_Draft'),
        next_step: 'S07_Activation'
      }, effectiveTenantId, effectiveUserName, mode);
      await loadInitialData();
      const stageVal = mode === 'DRAFT' ? 'DRAFT' : (mode === 'PARTIAL' ? 'PARTIAL' : true);
      setStageConfirmedMap(prev => ({
        ...prev,
        [activePartyId]: { ...(prev[activePartyId] || {}), s07: stageVal }
      }));
      setIsStageModalOpen(false);
      setActivePartyId(null);
      setWizardParty(null);
    } catch (err) {
      setCenterAlert({
        isOpen: true,
        type: 'error',
        title: 'S07 Sales Team Error',
        message: err.message
      });
    }
  };

  const handleS07Activation = async (mode = 'CONFIRM') => {
    setActivationErrors([]);
    try {
      const res = await activatePartner(activePartyId, s08ActivationStatus, s08Remarks, effectiveTenantId, effectiveUserName, mode, s08SubStage);
      if (!res.success) {
        setActivationErrors(res.errors || []);
        setCenterAlert({
          isOpen: true,
          type: 'warning',
          title: 'Activation Notice',
          message: (res.errors || []).join('\n'),
          partnerName: '',
          partnerCode: '',
          status: s08ActivationStatus,
          confirmText: 'Dismiss',
          onConfirm: null
        });
      } else {
        const currentP = parties.find(p => p.id === activePartyId) || wizardParty;
        setShowWizard(false);
        setIsStageModalOpen(false);
        const stageVal = mode === 'DRAFT' ? 'DRAFT' : (mode === 'PARTIAL' ? 'PARTIAL' : true);
        setStageConfirmedMap(prev => ({
          ...prev,
          [activePartyId]: { ...(prev[activePartyId] || {}), s08: stageVal }
        }));
        await loadInitialData();

        setCenterAlert({
          isOpen: true,
          type: 'success',
          title: 'Channel Partner Activated',
          message: `🎉 Channel Partner status set to "${s08ActivationStatus}"${s08SubStage ? ` (${s08SubStage})` : ''} successfully!`,
          partnerName: currentP?.firm_name || '',
          partnerCode: currentP?.party_universal_code || currentP?.party_type || '',
          status: s08ActivationStatus,
          confirmText: 'Go to Party Master Report ➔',
          onConfirm: () => {
            switchTab('report');
          }
        });
      }
    } catch (err) {
      setCenterAlert({
        isOpen: true,
        type: 'error',
        title: 'Activation Error',
        message: err.message,
        partnerName: '',
        partnerCode: '',
        status: '',
        confirmText: 'Dismiss',
        onConfirm: null
      });
    }
  };

  const open360Modal = async (party) => {
    setView360Party(party);
    try {
      const details = await getParty360Details(party.id);
      setParty360Data(details);
      if (details?.party) {
        setView360Party(prev => ({ ...(prev || {}), ...details.party }));
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Option 1: Default confirm S00 to S01 (Keeps in Lead Data)
  const handleConfirmHandoffLead = async (leadItem) => {
    setActiveS00ActionMenuId(null);
    try {
      setLoadingTransfers(true);
      const res = await confirmLeadTransfer(leadItem.handoff_id, leadItem.party_id, 'Admin');
      if (res && res.success) {
        setCenterAlert({
          isOpen: true,
          type: 'success',
          title: 'Lead Transfer Confirmed',
          message: `Lead "${leadItem.firm_name || leadItem.lead_name}" confirmed successfully!`,
          subMessage: 'Party Master record initialized. Moving to Stage S01 Registration (Lead retained in Leads table).',
          confirmText: 'Continue to S01 ➔',
          onConfirm: null
        });
        invalidatePartyWorkspace(scope, 'party');
        const [freshParties, freshTrans] = await Promise.all([
          getPartyList(effectiveTenantId),
          getTransferredLeads(effectiveTenantId)
        ]);
        setParties(freshParties);
        setTransferredLeads(freshTrans);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('party_transferred_updated'));
        }
        const targetParty = freshParties.find(p => p.id === leadItem.party_id) || res.party;
        if (targetParty) {
          resumeWizard(targetParty);
        } else {
          setActivePartyId(leadItem.party_id);
          setS00Form(prev => ({
            ...prev,
            our_company: leadItem.our_company || leadItem.lead?.our_company || 'NSMLR'
          }));
        }
        setStageConfirmedMap(prev => ({
          ...prev,
          [leadItem.party_id]: { ...(prev[leadItem.party_id] || {}), s00: true }
        }));
        switchTab('s01', true);
        setIsStageModalOpen(true);
      }
    } catch (err) {
      setCenterAlert({
        isOpen: true,
        type: 'error',
        title: 'Transfer Confirmation Error',
        message: err.message
      });
    } finally {
      setLoadingTransfers(false);
    }
  };

  // Option 2: Confirm in S01 & Delete from Lead Data
  const handleConfirmAndPurgeHandoffLead = (leadItem) => {
    setActiveS00ActionMenuId(null);
    setCenterAlert({
      isOpen: true,
      type: 'warning',
      title: 'Move to S01 & Delete Lead Data?',
      message: `Are you sure you want to advance "${leadItem.firm_name || leadItem.lead_name}" to S01 and permanently remove the original lead from Lead Data?`,
      subMessage: 'All profile and contact details will be preserved in Party Master S01.',
      confirmText: 'Yes, Move & Delete Lead',
      cancelText: 'Cancel',
      onConfirm: async () => {
        try {
          setLoadingTransfers(true);
          const res = await confirmAndPurgeLeadTransfer(
            leadItem.handoff_id,
            leadItem.party_id,
            leadItem.lead_id,
            'Admin'
          );
          if (res && res.success) {
            invalidatePartyWorkspace(scope, 'party');
            const [freshParties, freshTrans] = await Promise.all([
              getPartyList(effectiveTenantId),
              getTransferredLeads(effectiveTenantId)
            ]);
            setParties(freshParties);
            setTransferredLeads(freshTrans);
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('party_transferred_updated'));
            }
            setCenterAlert({
              isOpen: true,
              type: 'success',
              title: 'Moved to S01 & Cleaned from Leads',
              message: `Partner "${leadItem.firm_name || leadItem.lead_name}" is now ready in S01. Original lead was safely removed from Lead Data.`,
              confirmText: 'Go to S01 ➔',
              onConfirm: () => switchTab('s01', true)
            });
          } else {
            throw new Error(res?.error || 'Failed to move and purge lead.');
          }
        } catch (err) {
          setCenterAlert({
            isOpen: true,
            type: 'error',
            title: 'Action Error',
            message: err.message
          });
        } finally {
          setLoadingTransfers(false);
        }
      }
    });
  };

  // Option 3: Revert back to Stage 08 in Lead Data
  const handleRevertHandoffLead = (leadItem) => {
    setActiveS00ActionMenuId(null);
    setCenterAlert({
      isOpen: true,
      type: 'warning',
      title: 'Revert to Lead Data Stage 08?',
      message: `Do you want to send "${leadItem.firm_name || leadItem.lead_name}" back to Lead Data Stage 08 with status "Pending Confirmation"?`,
      subMessage: 'This will remove the unconfirmed draft from S00 and restore the lead in Stage 08 for sales team review.',
      confirmText: 'Yes, Revert to Stage 08',
      cancelText: 'Cancel',
      onConfirm: async () => {
        try {
          setLoadingTransfers(true);
          const res = await revertLeadTransferToStage08(
            leadItem.handoff_id,
            leadItem.party_id,
            leadItem.lead_id,
            'Admin'
          );
          if (res && res.success) {
            invalidatePartyWorkspace(scope, 'party');
            const [freshParties, freshTrans] = await Promise.all([
              getPartyList(effectiveTenantId),
              getTransferredLeads(effectiveTenantId)
            ]);
            setParties(freshParties);
            setTransferredLeads(freshTrans);
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('party_transferred_updated'));
            }
            setCenterAlert({
              isOpen: true,
              type: 'success',
              title: 'Reverted to Stage 08',
              message: `Lead "${leadItem.firm_name || leadItem.lead_name}" reverted to Lead Data Stage 08 (Pending Confirmation).`,
              confirmText: 'OK',
              onConfirm: null
            });
          } else {
            throw new Error(res?.error || 'Failed to revert lead.');
          }
        } catch (err) {
          setCenterAlert({
            isOpen: true,
            type: 'error',
            title: 'Revert Error',
            message: err.message
          });
        } finally {
          setLoadingTransfers(false);
        }
      }
    });
  };
  // Note: getStageApprovalStatus moved above resumeWizard for consistent stage routing

  return (
    <div data-spc-module-theme className={styles.workspace}>
      <PartyMobileNav
        activeTab={activeTab}
        onSelectTab={switchTab}
        counts={stageCounts}
        onRefresh={loadInitialData}
        syncing={loading || loadingTransfers}
      />
      
      {/* ========================================================= */}
      {/* SUBMENU TAB DASHBOARD: PARTY MASTER DASHBOARD */}
      {/* ========================================================= */}
      {activeTab === 'dashboard' && (
        <PartyMasterDashboard
          parties={parties}
          transferredLeads={transferredLeads}
          loadingTransfers={loadingTransfers}
          onSwitchTab={switchTab}
          onNewParty={startNewPartyWizard}
          getStageApprovalStatus={getStageApprovalStatus}
          onConfirmHandoffLead={handleConfirmHandoffLead}
          resumeWizard={resumeWizard}
          setIsStageModalOpen={setIsStageModalOpen}
          refreshData={loadInitialData}
          refreshTransferredLeads={refreshTransferredLeads}
          orderFollowups={orderFollowups}
          orderFeedbacks={orderFeedbacks}
          monthlyFeedbacks={monthlyFeedbacks}
          complaints={complaints}
        />
      )}

      {/* ========================================================= */}
      {/* SUBMENU TAB ALL_PARTY_STAGE: ALL PARTY STAGE PIPELINE */}
      {/* ========================================================= */}
      {activeTab === 'all_party_stage' && (
        <div className="flex flex-col gap-2">
          {/* Bar 1: Ultra-compact single-line KPI + Action Bar (matched to Complaint Management) */}
          <div className="crm-saas-card px-2.5 py-1.5 flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center flex-wrap gap-2 min-w-0">
              <div className="hidden md:flex items-center gap-1.5 shrink-0">
                <div className="w-6 h-6 rounded-md bg-blue-500/12 border border-solid border-blue-500/25 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <Layers size={13} />
                </div>
                <span className="text-[13px] font-bold text-ink whitespace-nowrap">Party Master</span>
              </div>

              <div className="md:pl-2 md:border-0 md:border-l md:border-solid md:border-line flex items-center flex-nowrap overflow-x-auto no-scrollbar max-w-full md:flex-wrap gap-1.5 text-[12px] md:text-[11.5px] tabular-nums w-full md:w-auto">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/10 border border-solid border-sky-500/25 text-sky-700 dark:text-sky-300 font-semibold whitespace-nowrap shrink-0">
                  Total: <strong className="tabular-nums">{stageCounts.all}</strong>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-solid border-emerald-500/25 text-emerald-700 dark:text-emerald-300 font-semibold whitespace-nowrap shrink-0">
                  Active: <strong className="tabular-nums">{stageCounts.s08}</strong>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 border border-solid border-amber-500/25 text-amber-700 dark:text-amber-300 font-semibold whitespace-nowrap shrink-0">
                  In Pipeline: <strong className="tabular-nums">{Math.max(0, stageCounts.all - stageCounts.s08)}</strong>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-500/10 border border-solid border-red-500/25 text-red-600 dark:text-red-400 font-semibold whitespace-nowrap shrink-0">
                  S00: <strong className="tabular-nums">{stageCounts.s00}</strong>
                </span>
              </div>
            </div>

            <div className="flex items-center flex-wrap gap-1.5 w-full md:w-auto md:ml-auto shrink-0">
              <button
                type="button"
                onClick={() => switchTab('report')}
                className="px-2.5 py-1 bg-surface border border-solid border-line rounded-lg text-ink hover:bg-raised inline-flex items-center gap-1 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
              >
                <span>Report</span>
                <ArrowRight size={12} className="shrink-0" />
              </button>

              <TableViewToggle view={allStageTableView} onChange={setAllStageTableView} style={{ marginLeft: 0 }} />

              <button
                type="button"
                onClick={startNewPartyWizard}
                className="border-0 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1 cursor-pointer text-xs font-semibold shadow-xs transition whitespace-nowrap"
              >
                <Plus size={13} />
                <span>New Channel Partner</span>
              </button>
            </div>
          </div>

          {/* Bar 2: Row 1 = Full-width slim Stage Pills, Row 2 = Embedded UniversalFilterBar */}
          <div className="crm-saas-card px-2.5 py-1.5 flex flex-col gap-1.5">
            <div className="flex flex-nowrap overflow-x-auto no-scrollbar md:flex-wrap items-center gap-1 md:gap-0.5 bg-raised p-[3px] rounded-xl border border-solid border-line">
              <button
                type="button"
                aria-pressed={allStageFilter === 'ALL'}
                onClick={() => { setAllStageFilter('ALL'); setAllStageCurrentPage(1); }}
                className={`shrink-0 md:flex-1 justify-center px-2.5 md:px-2 py-1 rounded-lg border-0 cursor-pointer text-xs font-semibold whitespace-nowrap flex items-center gap-1 transition ${
                  allStageFilter === 'ALL'
                    ? 'bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs'
                    : 'bg-transparent text-muted hover:text-ink hover:bg-surface'
                }`}
              >
                <span>All</span>
                <span
                  className={`text-[12px] md:text-[10.5px] px-1.5 py-0.5 rounded-full tabular-nums leading-none whitespace-nowrap shrink-0 ${
                    allStageFilter === 'ALL' ? 'bg-white/25 text-white' : 'bg-surface text-ink'
                  }`}
                >
                  {stageCounts.all}
                </span>
              </button>

              {[
                { id: 'S00', short: 'S00', name: 'Transferred', full: 'S00 Transferred to Party', count: stageCounts.s00, color: '#ef4444' },
                { id: 'S01', short: 'S01', name: 'Profile', full: 'S01 Profile Creation', count: stageCounts.s01, color: '#3b82f6' },
                { id: 'S02', short: 'S02', name: 'Hub', full: 'S02 Distributor Hub', count: stageCounts.s02, color: '#60a5fa' },
                { id: 'S03', short: 'S03', name: 'Dealer', full: 'S03 Dealer Link', count: stageCounts.s03, color: '#10b981' },
                { id: 'S04', short: 'S04', name: 'Sub', full: 'S04 Sub-Dealer Link', count: stageCounts.s04, color: '#f59e0b' },
                { id: 'S05', short: 'S05', name: 'Comm', full: 'S05 Commercial Details', count: stageCounts.s05, color: '#eab308' },
                { id: 'S06', short: 'S06', name: 'Terr', full: 'S06 Territory & Products', count: stageCounts.s06, color: '#a855f7' },
                { id: 'S07', short: 'S07', name: 'Team', full: 'S07 Sales Team Mapping', count: stageCounts.s07, color: '#ec4899' },
                { id: 'S08', short: 'S08', name: 'Active', full: 'S08 Partner Activation', count: stageCounts.s08, color: '#10b981' }
              ].map(stage => {
                const isSelected = allStageFilter === stage.id;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    title={stage.full}
                    aria-pressed={isSelected}
                    onClick={() => {
                      if (stage.id === 'S00') {
                        switchTab('s00');
                      } else {
                        setAllStageFilter(isSelected ? 'ALL' : stage.id);
                        setAllStageCurrentPage(1);
                      }
                    }}
                    style={isSelected ? {
                      background: `color-mix(in srgb, ${stage.color} 14%, var(--spc-view-surface))`,
                      borderColor: stage.color
                    } : undefined}
                    className={`shrink-0 md:flex-1 justify-center px-2.5 md:px-1.5 py-1 rounded-lg cursor-pointer whitespace-nowrap flex items-center gap-1 transition text-xs ${
                      isSelected ? 'border border-solid font-bold text-ink shadow-xs' : 'border border-solid border-transparent bg-transparent hover:bg-surface font-medium text-muted hover:text-ink'
                    }`}
                  >
                    <span
                      style={{
                        color: `color-mix(in srgb, ${stage.color} 35%, var(--spc-view-text))`,
                        background: `color-mix(in srgb, ${stage.color} 14%, var(--spc-view-surface))`
                      }}
                      className="text-[11px] md:text-[10px] font-bold px-1 py-0.5 rounded tabular-nums leading-none whitespace-nowrap shrink-0"
                    >
                      {stage.short}
                    </span>
                    <span className="hidden xl:inline">{stage.name}</span>
                    <span
                      style={isSelected ? {
                        background: `color-mix(in srgb, ${stage.color} 18%, var(--spc-view-surface))`,
                        color: `color-mix(in srgb, ${stage.color} 35%, var(--spc-view-text))`
                      } : undefined}
                      className={`text-[11.5px] md:text-[10px] font-bold px-1.5 py-0.5 rounded-full tabular-nums leading-none whitespace-nowrap shrink-0 ${isSelected ? '' : 'bg-surface text-ink'}`}
                    >
                      {stage.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Global Universal Search & Filter Bar (Embedded) */}
            <UniversalFilterBar
              variant="embedded"
              className="pt-1 border-0 border-t border-solid border-line"
              searchValue={allStageSearch}
              onSearchChange={val => { setAllStageSearch(val); setAllStageCurrentPage(1); }}
              searchPlaceholder="Search Firm, Code, Person, Mobile, District, State..."
              searchAriaLabel="Search channel partners"
              filterSheetTitle="All Parties Filters"
              activeFilterCount={allStageActiveFilterCount}
              onReset={handleResetAllStageFilters}
              showResetAlways={true}
              resetLabel="Reset"
              filters={
                <>
                  <div className="w-full sm:w-auto min-w-0 sm:min-w-[185px] sm:max-w-[240px]">
                    <UniversalBranchSelect
                      mode="filter"
                      value={allStageCompanyFilter}
                      onChange={val => { setAllStageCompanyFilter(val || 'ALL'); setAllStageCurrentPage(1); }}
                      branches={dynamicBranches}
                      allValue="ALL"
                      allLabel="All Branches"
                      title="FILTER BY BRANCH"
                      triggerStyle={{
                        minHeight: '36px',
                        height: '36px',
                        padding: '0.2rem 0.6rem',
                        borderRadius: '8px'
                      }}
                    />
                  </div>

                  <select
                    aria-label="Channel tier filter"
                    value={allStageTierFilter}
                    onChange={e => { setAllStageTierFilter(e.target.value); setAllStageCurrentPage(1); }}
                    className={UFB_SELECT_CLASS}
                  >
                    <option value="ALL">All Channel Tiers</option>
                    {availableStageTiers.map(tier => (
                      <option key={tier} value={tier}>
                        {tier === 'Distributor' ? 'Level 1: Distributor' : tier === 'Dealer' ? 'Level 2: Dealer' : tier === 'Sub-Dealer' ? 'Level 3: Sub-Dealer' : tier}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="State filter"
                    value={allStageStateFilter}
                    onChange={e => handleSharedStageStateChange(e.target.value)}
                    className={UFB_SELECT_CLASS}
                  >
                    <option value="ALL">All States ({availableReportStates.length})</option>
                    {availableReportStates.map(st => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </>
              }
              moreFilters={
                <>
                  <select
                    aria-label="District filter"
                    value={allStageStateFilter === 'ALL' ? 'ALL' : allStageDistrictFilter}
                    onChange={e => { setAllStageDistrictFilter(e.target.value); setAllStageCurrentPage(1); }}
                    disabled={allStageStateFilter === 'ALL'}
                    className={`${UFB_SELECT_CLASS} w-full ${
                      allStageStateFilter === 'ALL' ? 'text-muted opacity-65 cursor-not-allowed' : ''
                    }`}
                    title={allStageStateFilter === 'ALL' ? 'Select a State first to filter by District' : `Filter by District in ${allStageStateFilter}`}
                  >
                    <option value="ALL">
                      {allStageStateFilter === 'ALL' ? 'Select State for District' : `All Districts (${availableStageDistricts.length})`}
                    </option>
                    {availableStageDistricts.map(dist => (
                      <option key={dist} value={dist}>{dist}</option>
                    ))}
                  </select>

                  <select
                    aria-label="Party status filter"
                    value={allStageStatusFilter}
                    onChange={e => { setAllStageStatusFilter(e.target.value); setAllStageCurrentPage(1); }}
                    className={`${UFB_SELECT_CLASS} w-full`}
                  >
                    <option value="ALL">All Statuses (Active &amp; Draft)</option>
                    <option value="Active">Active Verified Only</option>
                    <option value="Draft">In-Progress Drafts Only</option>
                  </select>
                </>
              }
            />
          </div>
          <div className={styles.tableCard}>
            <div className={`${styles.viewport} ${isAllStageMobile && allStageTableView === 'tiles' ? styles.viewportCards : ''}`}>
              {isAllStageMobile && allStageTableView === 'tiles' ? (
                <PartyMobileCardList
                  id="Party/PartyMasterModule-1"
                  emptyState={
                    <div className="py-4 text-center text-muted">
                      <div className="text-[15.5px] font-bold text-ink mb-1.5">
                        No Channel Partners match the selected stage filter
                      </div>
                      <div className="text-[12.5px] text-muted mb-3">
                        Try clearing search filters or selecting another stage.
                      </div>
                      <button
                        type="button"
                        onClick={handleResetAllStageFilters}
                        className="py-2 px-4 bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-solid border-sky-500/30 rounded-lg cursor-pointer text-xs font-bold"
                      >
                        Reset Stage Filters
                      </button>
                    </div>
                  }
                  cards={paginatedAllStageParties.map(p => {
                    const isDist = p.party_type === 'Distributor';
                    const isDealer = p.party_type === 'Dealer';
                    const badgeInfo = getStageBadgeInfo(p);
                    const isActive = p.final_status === 'Active' || p.party_status === 'Active';
                    const isSelected = selectedAllStageIds.includes(p.id);
                    const app = getStageApprovalStatus(p);
                    const nextStage = getNextPendingStage(p);
                    const contactEntries = buildPartyContactEntries(p);
                    const firstPhone = contactEntries.flatMap(e => e.phones)[0] || p.primary_mobile || p.biz_contact_no_1 || '';
                    const phoneDigits = String(firstPhone).replace(/\D/g, '');
                    const code = p.distributor_code || p.dealer_code || p.sub_dealer_code || p.party_universal_code || 'UNASSIGNED';
                    const comp = (p.our_company === 'NSTL' || p.our_company === 'NSTLP') ? 'NSTLP' : (p.our_company || 'NSMLR');
                    const stagesList = [
                      { id: 's01', label: 'S01', done: app.s01 },
                      { id: isDist ? 's02' : isDealer ? 's03' : 's04', label: isDist ? 'S02' : isDealer ? 'S03' : 'S04', done: isDist ? app.s02 : isDealer ? app.s03 : app.s04 },
                      { id: 's05', label: 'S05', done: app.s05 },
                      { id: 's06', label: 'S06', done: app.s06 },
                      { id: 's07', label: 'S07', done: app.s07 },
                      { id: 's08', label: 'S08', done: app.s08 }
                    ];

                    return {
                      key: p.id,
                      title: p.firm_name || p.legal_name || 'Channel Partner',
                      selected: isSelected,
                      checkbox: (
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleSelectAllStageParty(p.id)}
                          aria-label={`Select ${p.firm_name}`}
                          className="cursor-pointer w-[18px] h-[18px] border border-solid border-line-strong rounded accent-accent"
                        />
                      ),
                      badges: (
                        <>
                          <MobileCopyId
                            value={code}
                            className={isDist ? 'text-sky-600 dark:text-sky-400' : isDealer ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}
                          />
                          <span className={`text-[10.5px] font-bold px-1.5 py-0.5 rounded border border-solid ${
                            isDist
                              ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25'
                              : isDealer
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25'
                          }`}>
                            {p.party_type}
                          </span>
                          <span className={`text-[10.5px] font-extrabold px-1.5 py-0.5 rounded border border-solid ${
                            comp === 'NSTLP'
                              ? 'bg-pink-500/15 text-pink-700 dark:text-pink-300 border-pink-500/35'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35'
                          }`}>
                            {comp}
                          </span>
                        </>
                      ),
                      statusBadge: renderOperationalStatusBadge(p),
                      subtitle: (
                        <span
                          className="inline-block text-[11px] font-bold px-1.5 py-0.5 rounded border border-solid"
                          style={{ background: badgeInfo.bg, color: badgeInfo.color, borderColor: `${badgeInfo.color}40` }}
                        >
                          {badgeInfo.label}
                        </span>
                      ),
                      metaLeft: (
                        <span className="inline-flex items-center gap-1">
                          <MapPin size={12} className="text-sky-500 shrink-0" />
                          {p.district_name || '-'}{p.state_name ? `, ${p.state_name}` : ''}
                        </span>
                      ),
                      metaRight: firstPhone ? <MaskedPhoneDisplay phone={firstPhone} size="sm" /> : null,
                      quickContent: (
                        <div className="flex items-center gap-1 flex-wrap">
                          {stagesList.map(stg => {
                            const audit = p.stage_audit?.[stg.id];
                            const rawStageVal = p.meta_stages?.[stg.id] || p.meta?.stages?.[stg.id] || audit?.status;
                            const isDraft = rawStageVal === 'DRAFT' || audit?.status === 'DRAFT';
                            const isPartial = rawStageVal === 'PARTIAL' || audit?.status === 'PARTIAL';
                            const isConfirmed = (stg.done || rawStageVal === true || audit?.status === 'CONFIRMED') && !isDraft && !isPartial;
                            const isNextPending = !isActive && nextStage === stg.id;
                            const cls = isConfirmed
                              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                              : isPartial
                              ? 'border-amber-500 bg-amber-500/20 text-amber-700 dark:text-amber-400'
                              : isDraft
                              ? 'border-dashed border-slate-400 bg-slate-500/15 text-slate-600 dark:text-slate-300'
                              : isNextPending
                              ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-400'
                              : 'border-line bg-canvas text-muted';
                            return (
                              <button
                                key={stg.id}
                                type="button"
                                onClick={() => resumeWizard(p, stg.id)}
                                className={`min-h-[30px] px-2 py-0.5 rounded-md border border-solid text-[11px] font-bold cursor-pointer tabular-nums ${cls}`}
                              >
                                {isConfirmed ? '✓' : isPartial ? '⚡' : isDraft ? '📝' : '○'} {stg.label}
                              </button>
                            );
                          })}
                        </div>
                      ),
                      details: [
                        {
                          label: 'Contacts',
                          value: contactEntries.length > 0 ? (
                            <div className="flex flex-col gap-1">
                              {contactEntries.map(entry => (
                                <div key={entry.tag} className="flex items-center gap-1 flex-wrap text-[11.5px] tabular-nums">
                                  <span
                                    style={{ background: `${entry.color}20`, color: entry.color, borderColor: `${entry.color}40` }}
                                    className="text-[10px] font-extrabold px-1 py-0.5 rounded border border-solid shrink-0 leading-none"
                                  >
                                    {entry.tag}
                                  </span>
                                  <span className="font-semibold text-ink">{entry.name}</span>
                                  {entry.phones.map(num => (
                                    <MaskedPhoneDisplay key={`${entry.tag}-${num}`} phone={num} size="sm" />
                                  ))}
                                </div>
                              ))}
                            </div>
                          ) : (p.contact_person_name_1 || p.owner_name || 'Principal'),
                          wide: true,
                        },
                        ...(p.last_activity ? [{
                          label: 'Last Activity',
                          value: `${p.last_activity.stage || 'S01'} by ${p.last_activity.emp_name || 'Admin'} • ${p.last_activity.timestamp}`,
                          wide: true,
                        }] : []),
                        ...(p.external_sap_code || p.meta?.external_sap_code ? [{
                          label: 'ERP ID',
                          value: p.external_sap_code || p.meta?.external_sap_code,
                        }] : []),
                      ],
                      primaryActions: [
                        {
                          key: 'resume',
                          label: isActive ? 'Edit / Open' : `Resume ${nextStage.toUpperCase()}`,
                          icon: Sparkles,
                          primary: true,
                          onClick: () => resumeWizard(p, nextStage),
                        },
                        {
                          key: 'view360',
                          label: '360°',
                          icon: Eye,
                          onClick: () => open360Modal(p),
                        },
                      ],
                      moreActions: [
                        ...(phoneDigits.length >= 10 ? [{
                          key: 'call',
                          label: 'Call Partner',
                          sublabel: firstPhone,
                          icon: Phone,
                          onClick: () => { window.location.href = `tel:${phoneDigits.slice(-10)}`; },
                        }] : []),
                        {
                          key: 'delete',
                          label: 'Delete Partner',
                          sublabel: p.firm_name,
                          icon: Trash2,
                          danger: true,
                          onClick: () => handleDeleteParty(p),
                        },
                      ],
                    };
                  })}
                />
              ) : (
              <MobileTableView id="Party/PartyMasterModule-1" view={allStageTableView} hideToggle={true}><table data-column-resize-managed="true" style={{ width: '100%', minWidth: getPartyTotalWidth() - partyColWidths.actions + DEFAULT_PARTY_COL_WIDTHS.actions, tableLayout: 'fixed' }} className="border-collapse text-left text-[13.5px]">
              <thead className="sticky top-0 z-20 bg-raised">
                <tr className="bg-raised border-0 border-b border-solid border-line text-muted">
                  <th style={{ width: `${partyColWidths.select}px` }} className="sticky top-0 z-20 bg-raised py-3.5 px-3 text-center">
                    <input
                      type="checkbox"
                      checked={isAllAllStageSelected}
                      onChange={handleToggleSelectAllAllStage}
                      title="Select all on this page"
                      className="cursor-pointer w-[15px] h-[15px] border border-solid border-line-strong rounded accent-accent"
                    />
                    <ColumnResizer columnKey="select" isResizing={isPartyResizing('select')} onMouseDown={(e) => handlePartyResizeStart('select', e)} onTouchStart={(e) => handlePartyTouchStart('select', e)} onDoubleClick={() => handlePartyReset('select')} />
                  </th>
                  <th style={{ width: `${partyColWidths.index}px` }} className="sticky top-0 z-20 bg-raised py-3.5 px-2.5 text-center">
                    <div className="flex items-center justify-center w-full whitespace-normal break-words leading-tight">#</div>
                    <ColumnResizer columnKey="index" isResizing={isPartyResizing('index')} onMouseDown={(e) => handlePartyResizeStart('index', e)} onTouchStart={(e) => handlePartyTouchStart('index', e)} onDoubleClick={() => handlePartyReset('index')} />
                  </th>
                  <th style={{ width: `${partyColWidths.party_code}px` }} className="sticky top-0 z-20 bg-raised py-3.5 px-4">
                    <div className="flex items-center w-full whitespace-normal break-words leading-tight">Party Code &amp; Tier</div>
                    <ColumnResizer columnKey="party_code" isResizing={isPartyResizing('party_code')} onMouseDown={(e) => handlePartyResizeStart('party_code', e)} onTouchStart={(e) => handlePartyTouchStart('party_code', e)} onDoubleClick={() => handlePartyReset('party_code')} />
                  </th>
                  <th style={{ minWidth: `${partyColWidths.firm_name}px` }} className="sticky top-0 z-20 bg-raised py-3.5 px-4">
                    <div className="flex items-center w-full whitespace-normal break-words leading-tight">Firm Name &amp; Contact</div>
                    <ColumnResizer columnKey="firm_name" isResizing={isPartyResizing('firm_name')} onMouseDown={(e) => handlePartyResizeStart('firm_name', e)} onTouchStart={(e) => handlePartyTouchStart('firm_name', e)} onDoubleClick={() => handlePartyReset('firm_name')} />
                  </th>
                  <th style={{ width: `${partyColWidths.company_state}px` }} className="sticky top-0 z-20 bg-raised py-3.5 px-4">
                    <div className="flex items-center w-full whitespace-normal break-words leading-tight">Company / State</div>
                    <ColumnResizer columnKey="company_state" isResizing={isPartyResizing('company_state')} onMouseDown={(e) => handlePartyResizeStart('company_state', e)} onTouchStart={(e) => handlePartyTouchStart('company_state', e)} onDoubleClick={() => handlePartyReset('company_state')} />
                  </th>
                  <th style={{ width: `${partyColWidths.current_stage}px` }} className="sticky top-0 z-20 bg-raised py-3.5 px-4">
                    <div className="flex items-center w-full whitespace-normal break-words leading-tight">Current Stage</div>
                    <ColumnResizer columnKey="current_stage" isResizing={isPartyResizing('current_stage')} onMouseDown={(e) => handlePartyResizeStart('current_stage', e)} onTouchStart={(e) => handlePartyTouchStart('current_stage', e)} onDoubleClick={() => handlePartyReset('current_stage')} />
                  </th>
                  <th style={{ width: `${partyColWidths.pipeline}px` }} className="sticky top-0 z-20 bg-raised py-3.5 px-4">
                    <div className="flex items-center w-full whitespace-normal break-words leading-tight">8-Stage Onboarding Progress Pipeline</div>
                    <ColumnResizer columnKey="pipeline" isResizing={isPartyResizing('pipeline')} onMouseDown={(e) => handlePartyResizeStart('pipeline', e)} onTouchStart={(e) => handlePartyTouchStart('pipeline', e)} onDoubleClick={() => handlePartyReset('pipeline')} />
                  </th>
                  <th style={{ width: `${partyColWidths.status}px` }} className="sticky top-0 z-20 bg-raised py-3.5 px-4 text-center">
                    <div className="flex items-center justify-center w-full whitespace-normal break-words leading-tight">Status</div>
                    <ColumnResizer columnKey="status" isResizing={isPartyResizing('status')} onMouseDown={(e) => handlePartyResizeStart('status', e)} onTouchStart={(e) => handlePartyTouchStart('status', e)} onDoubleClick={() => handlePartyReset('status')} />
                  </th>
                  <th style={{ width: `${DEFAULT_PARTY_COL_WIDTHS.actions}px` }} className="sticky top-0 z-20 bg-raised py-3.5 px-2.5 text-center">
                    <div className="flex items-center justify-center w-full whitespace-normal break-words leading-tight">Actions</div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {paginatedAllStageParties.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 px-6 text-center text-muted">
                      <div className="text-[17px] font-semibold text-ink mb-2">
                        No Channel Partners match the selected stage filter
                      </div>
                      <div className="text-[13px] text-muted mb-2">
                        Try clearing search filters or selecting another stage.
                      </div>
                      <button
                        type="button"
                        onClick={handleResetAllStageFilters}
                        className="py-[7px] px-4 bg-sky-500/15 hover:bg-sky-500/25 text-sky-700 dark:text-sky-300 border border-solid border-sky-500/30 rounded-md cursor-pointer text-[13px] font-semibold transition-colors"
                      >
                        Reset Stage Filters
                      </button>
                    </td>
                  </tr>
                ) : (
                  paginatedAllStageParties.map((p, idx) => {
                    const isDist = p.party_type === 'Distributor';
                    const isDealer = p.party_type === 'Dealer';
                    const badgeInfo = getStageBadgeInfo(p);
                    const isActive = p.final_status === 'Active' || p.party_status === 'Active';
                    const isSelected = selectedAllStageIds.includes(p.id);
                    const app = getStageApprovalStatus(p);
                    const nextStage = getNextPendingStage(p);
                    const sNo = (validAllStageCurrentPage - 1) * effectiveAllStagePageSize + idx + 1;

                    // Stage pipeline steps configuration
                    const stagesList = [
                      { id: 's01', label: 'S01', title: 'Party Creation & Profile', done: app.s01 },
                      {
                        id: isDist ? 's02' : isDealer ? 's03' : 's04',
                        label: isDist ? 'S02' : isDealer ? 'S03' : 'S04',
                        title: isDist ? 'Distributor Hub Config' : isDealer ? 'Dealer Parent Distributor Link' : 'Sub-Dealer Parent Dealer Link',
                        done: isDist ? app.s02 : isDealer ? app.s03 : app.s04
                      },
                      { id: 's05', label: 'S05', title: 'Commercial & Security Terms', done: app.s05 },
                      { id: 's06', label: 'S06', title: 'Product & Territory Allocation', done: app.s06 },
                      { id: 's07', label: 'S07', title: 'Sales & Service Team Assignment', done: app.s07 },
                      { id: 's08', label: 'S08', title: 'Final Partner Activation', done: app.s08 }
                    ];

                    return (
                      <tr
                        key={p.id}
                        className={`border-0 border-b border-solid border-line transition-colors hover:bg-raised/60 ${
                          isSelected ? 'bg-blue-500/10' : 'bg-transparent'
                        }`}
                      >
                        {/* Checkbox */}
                        <td className="py-3.5 px-3 text-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectAllStageParty(p.id)}
                            className="cursor-pointer w-[15px] h-[15px] border border-solid border-line-strong rounded accent-accent"
                          />
                        </td>

                        {/* S.No */}
                        <td className="py-3.5 px-2.5 text-center text-muted font-semibold tabular-nums">
                          {sNo}
                        </td>

                        {/* Code & Tier */}
                        <td className="py-3.5 px-4">
                          <div className="md:hidden">
                            <MobileCopyId
                              value={p.distributor_code || p.dealer_code || p.sub_dealer_code || p.party_universal_code || 'UNASSIGNED'}
                              className={isDist ? 'text-sky-600 dark:text-sky-400' : isDealer ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}
                            />
                          </div>
                          <div className={`hidden md:block font-extrabold text-[14.5px] tabular-nums ${
                            isDist ? 'text-sky-600 dark:text-sky-400' : isDealer ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                          }`}>
                            {p.distributor_code || p.dealer_code || p.sub_dealer_code || p.party_universal_code || 'UNASSIGNED'}
                          </div>
                          {(p.external_sap_code || p.meta?.external_sap_code) && (
                            <div className="mt-0.5">
                              <span
                                className="inline-block text-[10.5px] font-bold px-1.5 py-px rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-solid border-indigo-500/30 tabular-nums"
                                title="Tenant ERP / Custom Software ID"
                              >
                                ERP: {p.external_sap_code || p.meta?.external_sap_code}
                              </span>
                            </div>
                          )}
                          <div className="mt-1">
                            <span className={`inline-block text-[11.5px] font-bold px-1.5 py-0.5 rounded border border-solid ${
                              isDist
                                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25'
                                : isDealer
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25'
                            }`}>
                              {isDist ? '👑 Distributor' : isDealer ? '🏪 Dealer' : '🛒 Sub-Dealer'}
                            </span>
                          </div>
                        </td>

                        {/* Firm & Contact */}
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-ink text-[14.5px] mb-1">{p.firm_name}</div>
                          {(() => {
                            const contactEntries = buildPartyContactEntries(p);
                            if (contactEntries.length === 0) {
                              return (
                                <div className="text-[12px] text-muted">
                                  {p.contact_person_name_1 || p.owner_name || 'Principal'}
                                </div>
                              );
                            }
                            return (
                              <div className="flex flex-col gap-1">
                                {contactEntries.map(entry => (
                                  <div key={entry.tag} className="text-[12px] text-muted flex items-center gap-1.5 flex-wrap leading-snug tabular-nums">
                                    <span
                                      style={{ background: `${entry.color}20`, color: entry.color, borderColor: `${entry.color}40` }}
                                      className="text-[10px] font-extrabold px-1.5 py-0.5 rounded border border-solid shrink-0 leading-none"
                                    >
                                      {entry.tag}
                                    </span>
                                    <span className="font-semibold text-ink">{entry.name}</span>
                                    {entry.phones.map(num => (
                                      <MaskedPhoneDisplay key={`${entry.tag}-${num}`} phone={num} size="sm" />
                                    ))}
                                  </div>
                                ))}
                              </div>
                            );
                          })()}
                        </td>

                        {/* Company & Territory */}
                        <td className="py-3.5 px-4 min-w-0">
                          <span className={`inline-block max-w-full text-[11px] font-extrabold px-1.5 py-0.5 rounded border border-solid ${
                            (p.our_company === 'NSTL' || p.our_company === 'NSTLP')
                              ? 'bg-pink-500/15 text-pink-700 dark:text-pink-300 border-pink-500/35'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35'
                          }`}>
                            {(p.our_company === 'NSTL' || p.our_company === 'NSTLP') ? 'NSTLP' : (p.our_company || 'NSMLR')}
                          </span>
                          <div
                            className="text-[12.5px] text-muted mt-1 leading-snug break-words"
                            title={`${p.state_name || 'Punjab'}${p.district_name ? ` • ${p.district_name}` : ''}`}
                          >
                            {p.state_name || 'Punjab'}{p.district_name ? ` • ${p.district_name}` : ''}
                          </div>
                        </td>

                        {/* Current Stage Badge */}
                        <td className="py-3.5 px-4">
                          <span
                            className="inline-block text-[11.5px] font-bold px-2 py-0.5 rounded-md border border-solid"
                            style={{
                              background: badgeInfo.bg,
                              color: badgeInfo.color,
                              borderColor: `${badgeInfo.color}40`
                            }}
                          >
                            {badgeInfo.label}
                          </span>
                        </td>

                        {/* 8-Stage Onboarding Progress Pipeline Stepper */}
                        <td className="py-3.5 px-4">
                          <div className="relative inline-flex items-center gap-x-0.5 gap-y-1.5 flex-wrap max-w-full">
                            {stagesList.map((stg, stgIdx) => {
                              const isNextPending = !isActive && nextStage === stg.id;
                              const audit = p.stage_audit?.[stg.id];
                              const rawStageVal = p.meta_stages?.[stg.id] || p.meta?.stages?.[stg.id] || audit?.status;
                              const isDraft = rawStageVal === 'DRAFT' || audit?.status === 'DRAFT';
                              const isPartial = rawStageVal === 'PARTIAL' || audit?.status === 'PARTIAL';
                              const isConfirmed = (stg.done || rawStageVal === true || audit?.status === 'CONFIRMED') && !isDraft && !isPartial;

                              const prevStg = stgIdx > 0 ? stagesList[stgIdx - 1] : null;
                              const prevAudit = prevStg ? p.stage_audit?.[prevStg.id] : null;
                              const prevRawVal = prevStg ? (p.meta_stages?.[prevStg.id] || p.meta?.stages?.[prevStg.id] || prevAudit?.status) : null;
                              const prevIsDraft = prevRawVal === 'DRAFT' || prevAudit?.status === 'DRAFT';
                              const prevIsPartial = prevRawVal === 'PARTIAL' || prevAudit?.status === 'PARTIAL';
                              const prevIsConfirmed = prevStg && (prevStg.done || prevRawVal === true || prevAudit?.status === 'CONFIRMED') && !prevIsDraft && !prevIsPartial;
                              const connectorCls = prevIsConfirmed
                                ? 'bg-emerald-500/45'
                                : prevIsPartial
                                ? 'bg-amber-500/45'
                                : 'bg-line';

                              const auditInfo = audit
                                ? (isDraft
                                    ? `📝 ${stg.label} Draft saved by: ${audit.emp_name} on ${audit.timestamp} (IST)`
                                    : isPartial
                                    ? `⚡ ${stg.label} Confirmed Partial by: ${audit.emp_name} on ${audit.timestamp} (IST)`
                                    : `✓ ${stg.label} Confirmed by: ${audit.emp_name} on ${audit.timestamp} (IST)`)
                                : isConfirmed
                                ? `✓ ${stg.label} Confirmed`
                                : isPartial
                                ? `⚡ ${stg.label} Confirmed Partial`
                                : isDraft
                                ? `📝 ${stg.label} Draft Saved`
                                : isNextPending
                                ? `⚡ ${stg.label} Next Pending Action`
                                : `○ ${stg.label} Upcoming`;

                              const stageBtnCls = isConfirmed
                                ? 'border border-solid border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/25'
                                : isPartial
                                ? 'border-[1.5px] border-solid border-amber-500 bg-amber-500/20 text-amber-700 dark:text-amber-400 shadow-[0_0_6px_rgba(245,158,11,0.3)] hover:bg-amber-500/30'
                                : isDraft
                                ? 'border-[1.5px] border-dashed border-slate-400 bg-slate-500/15 text-slate-600 dark:text-slate-300 hover:bg-slate-500/25'
                                : isNextPending
                                ? 'border-[1.5px] border-solid border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-400 shadow-[0_0_8px_rgba(14,165,233,0.35)] hover:bg-sky-500/25 hover:shadow-[0_0_10px_rgba(14,165,233,0.45)]'
                                : 'border border-solid border-line bg-canvas text-muted hover:bg-raised hover:text-ink';

                              const btnSymbol = isConfirmed ? '✓' : isPartial ? '⚡' : isDraft ? '📝' : '○';

                              return (
                                <React.Fragment key={stg.id}>
                                  {stgIdx > 0 && (
                                    <span aria-hidden="true" className={`w-2 h-[2px] rounded-full shrink-0 ${connectorCls}`} />
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => resumeWizard(p, stg.id)}
                                    title={`${stg.title}\n${auditInfo}\nClick to Open / Configure Stage`}
                                    className={`relative z-[1] inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-[11.5px] font-bold cursor-pointer transition-all tabular-nums ${stageBtnCls}`}
                                  >
                                    {btnSymbol} {stg.label}
                                  </button>
                                </React.Fragment>
                              );
                            })}
                          </div>

                          {/* Last Stage Activity Footnote */}
                          {p.last_activity && (
                            <div className="w-full mt-1.5 text-[11px] text-muted flex items-center gap-1.5 flex-wrap tabular-nums">
                              <span className="bg-sky-500/15 border border-solid border-sky-500/35 text-sky-700 dark:text-sky-400 px-1.5 py-px rounded font-extrabold text-[10.5px]">
                                {p.last_activity.stage || 'S01'}
                              </span>
                              <span>by <strong className="text-ink">{p.last_activity.emp_name || 'Admin'}</strong></span>
                              <span className="text-muted">• {p.last_activity.timestamp}</span>
                            </div>
                          )}
                        </td>

                        {/* Status */}
                        <td className="py-3.5 px-4 text-center">
                          {renderOperationalStatusBadge(p)}
                        </td>

                        {/* Actions */}
                        <td className="py-2 px-2.5 text-center w-[110px]">
                          <div className="inline-flex items-center gap-1.5 justify-center">
                            <button
                              type="button"
                              onClick={() => open360Modal(p)}
                              title={`Full 360° Profile: ${p.firm_name}`}
                              className="w-[30px] h-[30px] rounded-md bg-blue-600 hover:bg-blue-700 border-0 text-white inline-flex items-center justify-center cursor-pointer transition-colors"
                            >
                              <Eye size={14} />
                            </button>

                            <button
                              type="button"
                              onClick={() => resumeWizard(p, nextStage)}
                              title={isActive ? `Edit / Configure: ${p.firm_name}` : `Resume Stage ${nextStage.toUpperCase()}: ${p.firm_name}`}
                              className={`w-[30px] h-[30px] rounded-md border-0 text-white inline-flex items-center justify-center cursor-pointer transition-colors ${
                                isActive ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-amber-500 hover:bg-amber-600'
                              }`}
                            >
                              <Sparkles size={14} />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDeleteParty(p)}
                              title={`Delete ${p.firm_name}`}
                              className="w-[30px] h-[30px] rounded-md bg-red-500/12 border border-solid border-red-500/35 text-red-600 dark:text-red-400 hover:bg-red-500 hover:text-white inline-flex items-center justify-center cursor-pointer transition-colors"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table></MobileTableView>
              )}
            </div>

            {/* Unified Standard Bottom Page Navigation */}
            <StandardTablePagination
              currentPage={validAllStageCurrentPage}
              totalRecords={totalAllStageRecords}
              pageSize={allStagePageSize === 'All' ? 100000 : Number(allStagePageSize)}
              onPageChange={setAllStageCurrentPage}
              onPageSizeChange={setAllStagePageSize}
              className="rounded-b-[10px]"
            />
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* SUBMENU TAB S00: TRANSFERED TO PARTY MASTER (FROM STAGE 07) */}
      {/* ========================================================= */}

      {activeTab === 's00' && (
        <div>
          {/* S00 Search & Status Filter Controls Bar */}
          {/* Global Universal Search & Filter Bar (S00 Transferred Leads) */}
          <UniversalFilterBar
            searchValue={s00SearchTerm}
            onSearchChange={val => { setS00SearchTerm(val); setS00CurrentPage(1); }}
            searchPlaceholder="Search Lead ID, Firm, Contact, Mobile, City, State..."
            searchAriaLabel="Search transferred leads"
            filterSheetTitle="S00 Transferred Leads Filters"
            activeFilterCount={
              (s00StatusFilter !== 'ALL' ? 1 : 0) +
              (sharedStageCompanyFilter !== 'ALL' ? 1 : 0) +
              (sharedStageTierFilter !== 'ALL' ? 1 : 0) +
              (sharedStageStateFilter !== 'ALL' ? 1 : 0) +
              (sharedStageStateFilter !== 'ALL' && sharedStageDistrictFilter !== 'ALL' ? 1 : 0)
            }
            onReset={() => {
              setS00SearchTerm('');
              setS00StatusFilter('ALL');
              setSharedStageCompanyFilter('ALL');
              setSharedStageTierFilter('ALL');
              setSharedStageStateFilter('ALL');
              setSharedStageDistrictFilter('ALL');
              setS00CurrentPage(1);
            }}
            filters={
              <>
                <div className="w-full sm:w-auto min-w-0 sm:min-w-[185px] sm:max-w-[240px]">
                  <UniversalBranchSelect
                    mode="filter"
                    value={sharedStageCompanyFilter}
                    onChange={val => { setSharedStageCompanyFilter(val || 'ALL'); setS00CurrentPage(1); }}
                    branches={dynamicBranches}
                    allValue="ALL"
                    allLabel="All Branches"
                    title="FILTER BY BRANCH"
                    triggerStyle={{
                      minHeight: '36px',
                      height: '36px',
                      padding: '0.2rem 0.6rem',
                      borderRadius: '8px'
                    }}
                  />
                </div>

                <select
                  aria-label="S00 status filter"
                  value={s00StatusFilter}
                  onChange={e => { setS00StatusFilter(e.target.value); setS00CurrentPage(1); }}
                  className={UFB_SELECT_CLASS}
                >
                  <option value="ALL">All Status ({transferredLeads.length})</option>
                  <option value="PENDING">⏳ Pending Confirmation ({transferredLeads.filter(l => l.transfer_status !== 'CONFIRMED').length})</option>
                  <option value="CONFIRMED">✓ Confirmed in S01 ({transferredLeads.filter(l => l.transfer_status === 'CONFIRMED').length})</option>
                </select>
              </>
            }
            moreFilters={
              <>
                <select
                  aria-label="Channel tier filter"
                  value={sharedStageTierFilter}
                  onChange={e => { setSharedStageTierFilter(e.target.value); setS00CurrentPage(1); }}
                  className={`${UFB_SELECT_CLASS} w-full`}
                >
                  <option value="ALL">All Channel Tiers</option>
                  {availableStageTiers.map(tier => (
                    <option key={tier} value={tier}>{tier}</option>
                  ))}
                </select>

                <select
                  aria-label="State filter"
                  value={sharedStageStateFilter}
                  onChange={e => handleSharedStageStateChange(e.target.value)}
                  className={`${UFB_SELECT_CLASS} w-full`}
                >
                  <option value="ALL">All States ({availableReportStates.length})</option>
                  {availableReportStates.map(st => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>

                <select
                  aria-label="District filter"
                  value={sharedStageStateFilter === 'ALL' ? 'ALL' : sharedStageDistrictFilter}
                  onChange={e => { setSharedStageDistrictFilter(e.target.value); setS00CurrentPage(1); }}
                  disabled={sharedStageStateFilter === 'ALL'}
                  className={`${UFB_SELECT_CLASS} w-full ${
                    sharedStageStateFilter === 'ALL' ? 'text-muted opacity-65 cursor-not-allowed' : ''
                  }`}
                  title={sharedStageStateFilter === 'ALL' ? 'Select a State first to filter by District' : `Filter by District in ${sharedStageStateFilter}`}
                >
                  <option value="ALL">
                    {sharedStageStateFilter === 'ALL' ? 'Select State for District' : `All Districts (${availableStageDistricts.length})`}
                  </option>
                  {availableStageDistricts.map(dist => (
                    <option key={dist} value={dist}>{dist}</option>
                  ))}
                </select>
              </>
            }
            actions={
              <button
                type="button"
                onClick={refreshTransferredLeads}
                title="Refresh transferred leads from Lead Data"
                className={UFB_BTN_CLASS}
              >
                <RefreshCw size={14} /> Refresh
              </button>
            }
            mobileMoreItems={[
              { key: 'refresh_s00', label: 'Refresh S00', icon: RefreshCw, onClick: refreshTransferredLeads },
            ]}
            viewToggle={<TableViewToggle view={s00TableView} onChange={setS00TableView} />}
            primaryAction={{
              label: 'Onboard Direct Partner',
              mobileLabel: 'Onboard',
              icon: Plus,
              onClick: startNewPartyWizard,
              className: 'bg-emerald-600 hover:bg-emerald-700',
            }}
          />

          <div className={styles.tableCard}>
            <PartyTable
              id="Party/PartyMasterModule-2"
              widths={{ code: 176, company: 112, firm: 220, person: 185, location: 165, transferred: 145, status: 155, action: 144 }}
              view={s00TableView}
              mobileEmptyState={
                loadingTransfers ? (
                  <div className="py-4 text-center text-muted">
                    <RefreshCw size={22} className="animate-spin mx-auto mb-1.5 block" />
                    Loading transferred leads...
                  </div>
                ) : (
                  <div className="py-4 px-2 text-center">
                    <div className="text-[15px] font-bold text-ink mb-1">
                      {s00SearchTerm || s00StatusFilter !== 'ALL' || sharedStageCompanyFilter !== 'ALL' || sharedStageTierFilter !== 'ALL' || sharedStageStateFilter !== 'ALL' || sharedStageDistrictFilter !== 'ALL'
                        ? 'No transferred leads match your search criteria.'
                        : 'No leads transferred from Stage 08 yet.'}
                    </div>
                    <div className="text-[12.5px] text-muted mb-3">
                      {s00SearchTerm || s00StatusFilter !== 'ALL' || sharedStageCompanyFilter !== 'ALL' || sharedStageTierFilter !== 'ALL' || sharedStageStateFilter !== 'ALL' || sharedStageDistrictFilter !== 'ALL'
                        ? 'Try adjusting your search query or reset filters.'
                        : 'Won leads transferred from Stage 08 appear here.'}
                    </div>
                    <button
                      type="button"
                      onClick={startNewPartyWizard}
                      className="py-2 px-4 bg-blue-600 border-0 rounded-lg text-white font-bold text-xs cursor-pointer"
                    >
                      + Create Party Master Directly
                    </button>
                  </div>
                )
              }
              mobileCards={paginatedS00Leads.map(lead => {
                const isConfirmed = lead.transfer_status === 'CONFIRMED';
                const comp = (lead.our_company === 'NSTL' || lead.our_company === 'NSTLP') ? 'NSTLP' : (lead.our_company || 'NSMLR');
                const phoneDigits = String(lead.primary_mobile || '').replace(/\D/g, '');
                const handedAt = lead.handoff_at ? new Date(lead.handoff_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '-';
                return {
                  key: lead.handoff_id,
                  title: lead.firm_name || lead.lead_name || 'Transferred Lead',
                  badges: (
                    <>
                      <MobileCopyId value={lead.lead_universal_id || 'LEAD'} className="text-sky-600 dark:text-sky-400" />
                      <span className={`text-[10.5px] font-extrabold px-1.5 py-0.5 rounded border border-solid ${
                        comp === 'NSTLP'
                          ? 'bg-pink-500/15 text-pink-700 dark:text-pink-300 border-pink-500/35'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35'
                      }`}>
                        {comp}
                      </span>
                    </>
                  ),
                  statusBadge: (
                    <span className={`px-2 py-0.5 rounded text-[11px] font-bold border border-solid whitespace-nowrap ${
                      isConfirmed
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                    }`}>
                      {isConfirmed ? 'In S01' : 'Pending'}
                    </span>
                  ),
                  subtitle: `Category: ${lead.order_category || 'Agro Implements'}`,
                  metaLeft: (
                    <span className="inline-flex items-center gap-1">
                      <MapPin size={12} className="text-sky-500 shrink-0" />
                      {lead.district_name || 'Amritsar'}, {lead.state_name || 'Punjab'}
                    </span>
                  ),
                  metaRight: lead.contact_person || lead.lead_name || '-',
                  details: [
                    { label: 'Contact Person', value: lead.contact_person || lead.lead_name || '-' },
                    { label: 'Primary Mobile', value: <MaskedPhoneDisplay phone={lead.primary_mobile} size="sm" /> },
                    { label: 'Location', value: `${lead.district_name || 'Amritsar'}, ${lead.state_name || 'Punjab'}` },
                    { label: 'Transferred (IST)', value: handedAt },
                    { label: 'Category', value: lead.order_category || 'Agro Implements', wide: true },
                  ],
                  primaryActions: !isConfirmed ? [
                    {
                      key: 'confirm',
                      label: 'Confirm S01',
                      icon: CheckCircle2,
                      primary: true,
                      onClick: () => handleConfirmHandoffLead(lead),
                    },
                    ...(phoneDigits.length >= 10 ? [{
                      key: 'call',
                      label: 'Call',
                      icon: Phone,
                      href: `tel:${phoneDigits.slice(-10)}`,
                    }] : []),
                  ] : [
                    {
                      key: 'open_s01',
                      label: 'Open in S01',
                      icon: ArrowRight,
                      primary: true,
                      onClick: () => {
                        const targetP = parties.find(p => p.id === lead.party_id) || lead;
                        resumeWizard(targetP, 's01');
                        setIsStageModalOpen(true);
                      },
                    },
                    ...(phoneDigits.length >= 10 ? [{
                      key: 'call',
                      label: 'Call',
                      icon: Phone,
                      href: `tel:${phoneDigits.slice(-10)}`,
                    }] : []),
                  ],
                  moreActions: !isConfirmed ? [
                    {
                      key: 'move_purge',
                      label: 'Move to S01 & Delete Lead',
                      sublabel: 'Transfers full data & purges lead',
                      icon: ArrowRightLeft,
                      onClick: () => handleConfirmAndPurgeHandoffLead(lead),
                    },
                    {
                      key: 'revert',
                      label: 'Revert to Leads Stage 08',
                      sublabel: 'Pending confirmation in Leads',
                      icon: RotateCcw,
                      danger: true,
                      onClick: () => handleRevertHandoffLead(lead),
                    },
                  ] : [],
                };
              })}
            >
              {grid => <table data-column-resize-managed="true" style={{ width: '100%', minWidth: grid.minWidth, tableLayout: 'fixed' }} className="border-collapse text-left text-[13.5px]">
                {grid.columns}
              <thead className="sticky top-0 z-20 bg-raised">
                <tr className="bg-raised border-0 border-b border-solid border-line text-muted">
                  <th className="sticky top-0 z-20 bg-raised py-3.5 px-4 font-bold">Lead Universal ID{grid.handle('code')}</th>
                  <th className="sticky top-0 z-20 bg-raised py-3.5 px-4 font-bold">Our Company{grid.handle('company')}</th>
                  <th className="sticky top-0 z-20 bg-raised py-3.5 px-4 font-bold">Lead &amp; Firm Name{grid.handle('firm')}</th>
                  <th className="sticky top-0 z-20 bg-raised py-3.5 px-4 font-bold">Contact Person &amp; Phone{grid.handle('person')}</th>
                  <th className="sticky top-0 z-20 bg-raised py-3.5 px-4 font-bold">Location (State / District){grid.handle('location')}</th>
                  <th className="sticky top-0 z-20 bg-raised py-3.5 px-4 font-bold">Transferred At (IST){grid.handle('transferred')}</th>
                  <th className="sticky top-0 z-20 bg-raised py-3.5 px-4 font-bold">Status{grid.handle('status')}</th>
                  <th className="sticky top-0 z-20 bg-raised py-3.5 px-4 font-bold text-center">Action{grid.handle('action')}</th>
                </tr>
              </thead>
              <tbody>
                {loadingTransfers ? (
                  <tr>
                    <td colSpan="8" className="p-10 text-center text-muted">
                      <RefreshCw size={24} className="animate-spin mx-auto mb-2 block" />
                      Loading transferred leads...
                    </td>
                  </tr>
                ) : paginatedS00Leads.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="py-12 px-6 text-center">
                      <div className="text-[16.5px] font-bold text-ink mb-1.5">
                        {s00SearchTerm || s00StatusFilter !== 'ALL' || sharedStageCompanyFilter !== 'ALL' || sharedStageTierFilter !== 'ALL' || sharedStageStateFilter !== 'ALL' || sharedStageDistrictFilter !== 'ALL' ? 'No transferred leads match your search criteria.' : 'No leads transferred from Stage 08 yet.'}
                      </div>
                      <p className="text-muted text-[13.5px] max-w-[520px] mx-auto mt-0 mb-5">
                        {s00SearchTerm || s00StatusFilter !== 'ALL' || sharedStageCompanyFilter !== 'ALL' || sharedStageTierFilter !== 'ALL' || sharedStageStateFilter !== 'ALL' || sharedStageDistrictFilter !== 'ALL'
                          ? 'Try adjusting your search query or reset filters to view all records.'
                          : 'When an executive marks a deal as won in Lead Data > 08 - Transfer to Party (or Stage 07), click the "Transfer to Party Master (S00)" button to send it here.'}
                      </p>
                      {s00SearchTerm || s00StatusFilter !== 'ALL' || sharedStageCompanyFilter !== 'ALL' || sharedStageTierFilter !== 'ALL' || sharedStageStateFilter !== 'ALL' || sharedStageDistrictFilter !== 'ALL' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setS00SearchTerm('');
                            setS00StatusFilter('ALL');
                            setSharedStageCompanyFilter('ALL');
                            setSharedStageTierFilter('ALL');
                            setSharedStageStateFilter('ALL');
                            setSharedStageDistrictFilter('ALL');
                            setS00CurrentPage(1);
                          }}
                          className="py-2 px-4 bg-blue-500/15 hover:bg-blue-500/25 border border-solid border-blue-500 rounded-lg text-blue-600 dark:text-blue-400 font-bold cursor-pointer transition-colors"
                        >
                          Clear S00 Filters
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={startNewPartyWizard}
                          className="py-2.5 px-5 bg-blue-600 hover:bg-blue-700 border-0 rounded-lg text-white font-bold cursor-pointer transition-colors"
                        >
                          + Create Party Master Directly
                        </button>
                      )}
                    </td>
                  </tr>
                ) : (
                  paginatedS00Leads.map(lead => {
                    const isConfirmed = lead.transfer_status === 'CONFIRMED';
                    return (
                      <tr key={lead.handoff_id} className="border-0 border-b border-solid border-line hover:bg-raised/60 transition-colors">
                        <td className="py-3.5 px-4 font-bold text-sky-600 dark:text-sky-400 tabular-nums whitespace-nowrap">
                          {lead.lead_universal_id || 'LEAD'}
                        </td>
                        <td className="py-3.5 px-4">
                          <span className={`inline-block text-[11.5px] font-extrabold px-2 py-0.5 rounded-[5px] border border-solid ${
                            (lead.our_company === 'NSTL' || lead.our_company === 'NSTLP')
                              ? 'bg-pink-500/15 text-pink-700 dark:text-pink-300 border-pink-500/35'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35'
                          }`}>
                            {(lead.our_company === 'NSTL' || lead.our_company === 'NSTLP') ? 'NSTLP' : (lead.our_company || 'NSMLR')}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-ink">{lead.firm_name || lead.lead_name}</div>
                          <div className="text-xs text-muted">Category: {lead.order_category || 'Agro Implements'}</div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-ink mb-0.5">{lead.contact_person || lead.lead_name}</div>
                          <MaskedPhoneDisplay phone={lead.primary_mobile} size="sm" />
                        </td>
                        <td className="py-3.5 px-4 text-[13px]">
                          <div className="text-ink">{lead.state_name || 'Punjab'}</div>
                          <div className="text-muted">{lead.district_name || 'Amritsar'}</div>
                        </td>
                        <td className="py-3.5 px-4 text-[13px] text-muted tabular-nums">
                          {lead.handoff_at ? new Date(lead.handoff_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '-'}
                        </td>
                        <td className="py-3.5 px-4">
                          <span className={`inline-block px-2.5 py-0.5 rounded text-[11.5px] font-bold border border-solid whitespace-nowrap ${
                            isConfirmed
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                          }`}>
                            {isConfirmed ? '✓ Confirmed (In S01)' : '⏳ Pending Confirmation'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-center relative">
                          {!isConfirmed ? (
                            <div className="inline-flex items-center relative">
                              {/* Option 1 Main Button: Confirm to S01 (Default) */}
                              <button
                                type="button"
                                onClick={() => handleConfirmHandoffLead(lead)}
                                title="Default: Confirm to S01 (Keeps lead in Lead Data)"
                                className="py-[7px] px-3 bg-gradient-to-br from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700 border-0 rounded-l-md text-white font-bold text-xs cursor-pointer inline-flex items-center gap-1.5 shadow-[0_2px_6px_rgba(16,185,129,0.3)] transition-colors"
                              >
                                <CheckCircle2 size={13} /> Confirm S01
                              </button>

                              {/* Dropdown Toggle Trigger Button */}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveS00ActionMenuId(activeS00ActionMenuId === lead.handoff_id ? null : lead.handoff_id);
                                }}
                                title="More Transfer Options (Move & Delete, Revert to Stage 08)"
                                className="py-[7px] px-2 bg-emerald-700 hover:bg-emerald-800 border-0 border-l border-solid border-white/25 rounded-r-md text-white cursor-pointer inline-flex items-center justify-center transition-colors"
                              >
                                <ChevronDown size={14} />
                              </button>

                              {/* Floating Action Menu */}
                              {activeS00ActionMenuId === lead.handoff_id && (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className="absolute top-[calc(100%+4px)] right-0 z-[9999] bg-surface border border-solid border-line-strong rounded-[10px] shadow-2xl min-w-[min(100%,240px)] p-1.5 text-left"
                                >
                                  {/* Option 1: Default S00 to S01 */}
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmHandoffLead(lead)}
                                    className="w-full flex items-center gap-2.5 py-2 px-3 bg-transparent hover:bg-emerald-500/15 border-0 rounded-md text-ink text-[12.5px] cursor-pointer font-semibold text-left transition-colors"
                                  >
                                    <CheckCircle2 size={15} className="text-emerald-500 shrink-0" />
                                    <div>
                                      <div className="text-emerald-600 dark:text-emerald-400">Confirm to S01 (Default)</div>
                                      <div className="text-[11px] text-muted font-normal">Keeps lead in Lead Data</div>
                                    </div>
                                  </button>

                                  {/* Option 2: S00 to S01 Move & Delete Lead Data */}
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmAndPurgeHandoffLead(lead)}
                                    className="w-full flex items-center gap-2.5 py-2 px-3 bg-transparent hover:bg-sky-500/15 border-0 rounded-md text-ink text-[12.5px] cursor-pointer font-semibold text-left transition-colors"
                                  >
                                    <ArrowRightLeft size={15} className="text-sky-500 shrink-0" />
                                    <div>
                                      <div className="text-sky-600 dark:text-sky-400">Move to S01 &amp; Delete Lead</div>
                                      <div className="text-[11px] text-muted font-normal">Transfers full data &amp; purges lead</div>
                                    </div>
                                  </button>

                                  <div className="h-px bg-line my-1" />

                                  {/* Option 3: Revert to Stage 08 Pending Confirmation */}
                                  <button
                                    type="button"
                                    onClick={() => handleRevertHandoffLead(lead)}
                                    className="w-full flex items-center gap-2.5 py-2 px-3 bg-transparent hover:bg-red-500/15 border-0 rounded-md text-ink text-[12.5px] cursor-pointer font-semibold text-left transition-colors"
                                  >
                                    <RotateCcw size={15} className="text-red-500 shrink-0" />
                                    <div>
                                      <div className="text-red-600 dark:text-red-400">Revert to Leads Stage 08</div>
                                      <div className="text-[11px] text-muted font-normal">Pending Confirmation in Leads</div>
                                    </div>
                                  </button>
                                </div>
                              )}
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                const targetP = parties.find(p => p.id === lead.party_id) || lead;
                                resumeWizard(targetP, 's01');
                                setIsStageModalOpen(true);
                              }}
                              className="py-[7px] px-3 bg-blue-500/15 hover:bg-blue-500/25 border border-solid border-blue-500 rounded-md text-blue-600 dark:text-blue-400 font-bold text-[12.5px] cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                            >
                              Open in S01 ➔
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>}
            </PartyTable>

            {/* Unified Standard Bottom Page Navigation */}
            <StandardTablePagination
              currentPage={validS00CurrentPage}
              totalRecords={totalS00Records}
              pageSize={s00PageSize === 'All' ? 100000 : Number(s00PageSize)}
              onPageChange={setS00CurrentPage}
              onPageSizeChange={setS00PageSize}
              className="rounded-b-[10px]"
            />
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* SUBMENU TABS S01 TO S08: STAGE DATA TABLES */}
      {/* ========================================================= */}
      {['s01', 's02', 's03', 's04', 's05', 's06', 's07', 's08'].includes(activeTab) && (
        <StageDataTable
          stageId={activeTab}
          parties={parties}
          tenantId={effectiveTenantId}
          activePartyId={activePartyId}
          onSelectParty={handleSelectStageParty}
          getStageApprovalStatus={getStageApprovalStatus}
          onNewParty={startNewPartyWizard}
          onDeleteParty={handleDeleteParty}
          refreshData={loadInitialData}
          userName={effectiveUserName}
          moduleAccess={moduleAccess}
          userRole={userRole}
          employees={activeTab === 's07' ? employees : undefined}
          canBulkManageS07={activeTab === 's07' ? canBulkManageS07 : false}
          searchTerm={sharedStageSearch}
          onSearchChange={setSharedStageSearch}
          tierFilter={sharedStageTierFilter}
          onTierChange={setSharedStageTierFilter}
          stateFilter={sharedStageStateFilter}
          onStateChange={handleSharedStageStateChange}
          districtFilter={sharedStageDistrictFilter}
          onDistrictChange={setSharedStageDistrictFilter}
          availableStates={availableReportStates}
          availableDistricts={availableStageDistricts}
          availableTiers={availableStageTiers}
          companyFilter={sharedStageCompanyFilter}
          onCompanyChange={val => setSharedStageCompanyFilter(val || 'ALL')}
          branches={dynamicBranches}
        />
      )}

      {/* ========================================================= */}
      {/* POPUP ACTION MODAL FOR STAGES S01 TO S08 */}
      {/* ========================================================= */}
      <StageConfigModal
        isOpen={isStageModalOpen}
        activeTab={activeTab}
        onClose={() => {
          setIsStageModalOpen(false);
          setActivePartyId(null);
          setWizardParty(null);
        }}
        onSwitchTab={(tab) => {
          switchTab(tab, true);
          setIsStageModalOpen(true);
        }}
        modalParty={wizardParty || parties.find(p => p.id === activePartyId)}
        tenantId={effectiveTenantId}
        userCompany={userCompany}
        onDeleteParty={handleDeleteParty}
        approvals={getStageApprovalStatus(wizardParty || parties.find(p => p.id === activePartyId))}
        // S01
        s00Form={s00Form}
        setS00Form={setS00Form}
        s00ContactTab={s00ContactTab}
        setS00ContactTab={setS00ContactTab}
        s00Districts={s00Districts}
        locationStates={locationStates}
        handleS00StateChange={handleS00StateChange}
        handleS00Submit={handleS00Submit}
        // S02
        s01DistForm={s01DistForm}
        setS01DistForm={setS01DistForm}
        handleS01DistSubmit={handleS01DistSubmit}
        // S03
        s02DealerForm={s02DealerForm}
        setS02DealerForm={setS02DealerForm}
        activeDistributors={activeDistributors}
        handleS02DealerSubmit={handleS02DealerSubmit}
        // S04
        s03SubDealerForm={s03SubDealerForm}
        setS03SubDealerForm={setS03SubDealerForm}
        activeDealers={activeDealers}
        parties={parties}
        handleS03SubDealerSubmit={handleS03SubDealerSubmit}
        // S05
        s04CommForm={s04CommForm}
        setS04CommForm={setS04CommForm}
        handleS04CommercialSubmit={handleS04CommercialSubmit}
        // S06
        s05TerritoryForm={s05TerritoryForm}
        setS05TerritoryForm={setS05TerritoryForm}
        s05Districts={s05Districts}
        s06ProductCategory={s06ProductCategory}
        setS06ProductCategory={setS06ProductCategory}
        s05SelectedProducts={s05SelectedProducts}
        setS05SelectedProducts={setS05SelectedProducts}
        handleS05StateChange={handleS05StateChange}
        handleS05CombinedSubmit={handleS05CombinedSubmit}
        // S07
        s06TeamMap={s06TeamMap}
        setS06TeamMap={setS06TeamMap}
        employeeNames={employeeNames}
        handleS06TeamSubmit={handleS06TeamSubmit}
        // S08
        s08ActivationStatus={s08ActivationStatus}
        setS08ActivationStatus={setS08ActivationStatus}
        s08SubStage={s08SubStage}
        setS08SubStage={setS08SubStage}
        s08Remarks={s08Remarks}
        setS08Remarks={setS08Remarks}
        handleS07Activation={handleS07Activation}
        activationErrors={activationErrors}
      />

      {/* ========================================================= */}
      {/* TAB 1: PARTY MASTER REPORT & HIERARCHY TABLE */}
      {/* ========================================================= */}
      {(activeTab === 'report' || activeTab === 'r03') && (
        <div>
          {/* ========================================================= */}
          {/* KPI SUMMARY METRICS RIBBON */}
          {/* ========================================================= */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 mb-2 lux-stagger">
            <ExecutiveKpiCard
              compact
              label="Total Filtered"
              value={reportMetrics.total}
              tone="indigo"
              icon={Building2}
            />
            <ExecutiveKpiCard
              compact
              label="Distributors"
              value={reportMetrics.distCount}
              tone="sky"
              icon={Crown}
            />
            <ExecutiveKpiCard
              compact
              label="Dealers"
              value={reportMetrics.dealerCount}
              tone="emerald"
              icon={Store}
            />
            <ExecutiveKpiCard
              compact
              label="Sub-Dealers"
              value={reportMetrics.subDealerCount}
              tone="amber"
              icon={ShoppingCart}
            />
            <ExecutiveKpiCard
              compact
              label="Active Verified"
              value={reportMetrics.activeCount}
              valueSuffix={reportMetrics.pendingCount > 0 ? `(${reportMetrics.pendingCount} draft)` : undefined}
              tone="teal"
              icon={CheckCircle2}
            />
            <ExecutiveKpiCard
              compact
              label="Total Sec. Deposit"
              value={`₹${reportMetrics.totalSecurityDeposit >= 10000000
                ? `${(reportMetrics.totalSecurityDeposit / 10000000).toFixed(2)} Cr`
                : reportMetrics.totalSecurityDeposit >= 100000
                ? `${(reportMetrics.totalSecurityDeposit / 100000).toFixed(1)} L`
                : Number(reportMetrics.totalSecurityDeposit).toLocaleString('en-IN')}`}
              tone="emerald"
              icon={ShieldCheck}
            />
          </div>

          {/* ========================================================= */}
          {/* CONTROLS BAR: GLOBAL UNIVERSAL SEARCH, EXPORT, COLUMNS, FILTERS */}
          {/* ========================================================= */}
          <UniversalFilterBar
            searchValue={searchTerm}
            onSearchChange={val => { setSearchTerm(val); setReportCurrentPage(1); }}
            searchPlaceholder="Search Firm, Legal Name, Code, Mobile, GSTIN, PAN, State, District..."
            searchAriaLabel="Search party report"
            filterSheetTitle="Party Report Filters"
            moreMenuTitle="Report Actions"
            activeFilterCount={activeReportFilterCount}
            onReset={handleResetFilters}
            showResetAlways={true}
            resetLabel="Clear Filters"
            filters={
              <>
                <div className="min-w-0 w-full sm:w-auto sm:min-w-[180px]">
                  <UniversalBranchSelect
                    mode="filter"
                    compact
                    value={companyFilter}
                    onChange={val => { setCompanyFilter(val); setReportCurrentPage(1); }}
                    branches={scopedCompanyOptions}
                    allValue="ALL"
                    allLabel={effectiveBranchAccess.isAllBranches ? 'All Companies' : 'All Assigned Branches'}
                    hideAllOption={!(effectiveBranchAccess.isAllBranches || scopedCompanyOptions.length > 1)}
                    title="BRANCH / COMPANY FILTER"
                    portalZIndex={110050}
                  />
                </div>

                <select
                  aria-label="Party tier filter"
                  value={typeFilter}
                  onChange={e => { setTypeFilter(e.target.value); setReportCurrentPage(1); }}
                  className={UFB_SELECT_CLASS}
                >
                  <option value="ALL">All Party Tiers</option>
                  <option value="Distributor">Level 1: Distributor</option>
                  <option value="Dealer">Level 2: Dealer</option>
                  <option value="Sub-Dealer">Level 3: Sub-Dealer</option>
                </select>

                <select
                  aria-label="State filter"
                  value={stateFilter}
                  onChange={e => { setStateFilter(e.target.value); setReportCurrentPage(1); }}
                  className={UFB_SELECT_CLASS}
                >
                  <option value="ALL">All States ({availableReportStates.length})</option>
                  {availableReportStates.map(st => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </>
            }
            moreFilters={
              <>
                <select
                  aria-label="Billing route filter"
                  value={billingFilter}
                  onChange={e => { setBillingFilter(e.target.value); setReportCurrentPage(1); }}
                  className={`${UFB_SELECT_CLASS} w-full`}
                >
                  <option value="ALL">All Billing Routes</option>
                  <option value="DIRECT_COMPANY_BILLING">Direct Company Billing</option>
                  <option value="DISTRIBUTOR_BILLED">Distributor Billed</option>
                  <option value="DEALER_BILLED">Dealer Billed</option>
                </select>

                <select
                  aria-label="Onboarding stage filter"
                  value={stageFilter}
                  onChange={e => { setStageFilter(e.target.value); setReportCurrentPage(1); }}
                  className={`${UFB_SELECT_CLASS} w-full`}
                >
                  <option value="ALL">All Stages (S01 - S08)</option>
                  <option value="S01">Stage S01: Profile / Creation</option>
                  <option value="S02">Stage S02: Distributor Hub</option>
                  <option value="S03">Stage S03: Dealer Parent Link</option>
                  <option value="S04">Stage S04: Sub-Dealer Parent Link</option>
                  <option value="S05">Stage S05: Commercial &amp; Billing</option>
                  <option value="S06">Stage S06: Products &amp; Territory</option>
                  <option value="S07">Stage S07: Team Mapping</option>
                  <option value="S08">Stage S08: Final Activation</option>
                </select>

                <select
                  aria-label="Account status filter"
                  value={statusFilter}
                  onChange={e => { setStatusFilter(e.target.value); setReportCurrentPage(1); }}
                  className={`${UFB_SELECT_CLASS} w-full`}
                >
                  <option value="ALL">All Onboarded Partners (Excludes S00 Leads)</option>
                  <option value="Active">Active Partners Only</option>
                  <option value="Draft">Incomplete / In-Progress (S01-S07)</option>
                  <option value="S00">S00 Transferred Leads Only</option>
                  <option value="EVERYTHING">All Records (Including S00 Leads)</option>
                </select>
              </>
            }
            actions={
              <>
                {/* 22-Column Visibility Selector Dropdown */}
                <button
                  type="button"
                  onClick={() => setShowColumnSelector(prev => !prev)}
                  title="Customize visible report columns"
                  className={`h-9 inline-flex items-center gap-1.5 px-3 border border-solid rounded-lg cursor-pointer font-semibold text-[13px] transition-colors whitespace-nowrap shrink-0 ${
                    showColumnSelector
                      ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500'
                      : 'bg-canvas text-ink border-line hover:bg-raised'
                  }`}
                >
                  <Filter size={14} /> Columns <span className="tabular-nums">({Object.values(visibleColumns).filter(Boolean).length}/22)</span> <ChevronDown size={14} />
                </button>

                <ExportSplitButton
                  onExportExcel={() => exportPartyReportExcel(false)}
                  onExportCsv={() => exportPartyReportCSV(false)}
                  filteredCount={filteredParties.length}
                  label="Export"
                  size="sm"
                  title="Export filtered party records to Excel or CSV"
                />
              </>
            }
            mobileMoreItems={[
              {
                key: 'columns',
                label: 'Visible Columns',
                icon: Filter,
                badge: `${Object.values(visibleColumns).filter(Boolean).length}/22`,
                onClick: () => setShowColumnSelector(prev => !prev)
              },
              ...(canExport ? [{
                key: 'export_csv',
                label: 'Export',
                icon: Download,
                onClick: () => exportPartyReportExcel(false)
              }] : [])
            ]}
            viewToggle={<TableViewToggle view={reportTableView} onChange={setReportTableView} />}
            modals={showColumnSelector && (
              <div className="crm-saas-card fixed inset-x-3 bottom-3 md:inset-x-auto md:bottom-auto md:absolute md:right-0 md:top-12 bg-surface border-[1.5px] border-solid border-line-strong rounded-xl shadow-2xl px-3 py-2.5 md:w-[380px] max-h-[70dvh] z-[99990] flex flex-col gap-2.5 overflow-hidden">
                <div className="flex items-center justify-between border-0 border-b border-solid border-line pb-2 shrink-0">
                  <span className="text-[12px] font-extrabold text-muted uppercase tracking-wide">
                    Select Visible Columns
                  </span>
                  <div className="flex gap-1.5 items-center">
                    <button
                      type="button"
                      onClick={() => {
                        setVisibleColumns({
                          serialNo: true, partyCode: true, firmName: true, legalName: true,
                          tier: true, company: true, parentFirm: true, constitution: true,
                          contactPerson: true, mobile: true, email: true, state: true,
                          district: true, tehsilCity: true, gstin: true, pan: true,
                          billingRoute: true, securityDeposit: true, productCategory: true,
                          onboardingStage: true, accountStatus: true, createdDate: true, actions: true
                        });
                      }}
                      className="text-[11px] py-0.5 px-2 rounded bg-blue-500/15 hover:bg-blue-500/25 text-blue-600 dark:text-blue-400 border border-solid border-blue-500/40 cursor-pointer font-bold transition-colors"
                    >
                      Show All
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setVisibleColumns({
                          serialNo: true, partyCode: true, firmName: true, legalName: false,
                          tier: true, company: true, parentFirm: true, constitution: false,
                          contactPerson: true, mobile: true, email: false, state: true,
                          district: true, tehsilCity: false, gstin: true, pan: false,
                          billingRoute: true, securityDeposit: true, productCategory: true,
                          onboardingStage: true, accountStatus: true, createdDate: false, actions: true
                        });
                      }}
                      className="text-[11px] py-0.5 px-2 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-600 dark:text-emerald-400 border border-solid border-emerald-500/40 cursor-pointer font-bold transition-colors"
                    >
                      Defaults
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowColumnSelector(false)}
                      aria-label="Close column selector"
                      className="w-6 h-6 rounded border-0 bg-transparent text-muted hover:text-ink inline-flex items-center justify-center cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>

                <div className="max-h-[340px] overflow-y-auto flex flex-col gap-1 pr-1 flex-1 min-h-0">
                  {[
                    { key: 'serialNo', label: '# S.No' },
                    { key: 'partyCode', label: 'Party Universal Code' },
                    { key: 'firmName', label: 'Firm Name' },
                    { key: 'legalName', label: 'Legal / Trade Name' },
                    { key: 'tier', label: 'Party Tier' },
                    { key: 'company', label: 'Operating Company' },
                    { key: 'parentFirm', label: 'Parent Distributor / Dealer' },
                    { key: 'constitution', label: 'Constitution Type' },
                    { key: 'contactPerson', label: 'Contact Person' },
                    { key: 'mobile', label: 'Primary Mobile' },
                    { key: 'email', label: 'Official Business Email' },
                    { key: 'state', label: 'State' },
                    { key: 'district', label: 'District' },
                    { key: 'tehsilCity', label: 'Location Name' },
                    { key: 'gstin', label: 'GSTIN' },
                    { key: 'pan', label: 'PAN' },
                    { key: 'billingRoute', label: 'Billing Route Type' },
                    { key: 'securityDeposit', label: 'Security Deposit (₹ & Mode)' },
                    { key: 'productCategory', label: 'Product Category' },
                    { key: 'onboardingStage', label: 'Onboarding Stage' },
                    { key: 'accountStatus', label: 'Account Status' },
                    { key: 'actions', label: 'Action Column' }
                  ].map(col => (
                    <label
                      key={col.key}
                      className={`flex items-center gap-2 text-[13px] text-ink cursor-pointer py-1 px-1.5 rounded transition-colors hover:bg-raised ${
                        visibleColumns[col.key] !== false ? 'bg-raised/70' : 'bg-transparent'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={visibleColumns[col.key] !== false}
                        onChange={e => setVisibleColumns(prev => ({ ...prev, [col.key]: e.target.checked }))}
                        className="cursor-pointer border border-solid border-line-strong rounded accent-blue-500"
                      />
                      <span>{col.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          />

          {/* ========================================================= */}
          {/* DISCRETE INDIVIDUAL COLUMN ENTERPRISE REPORT TABLE */}
          {/* ========================================================= */}
          <div className={styles.tableCard}>
            <PartyTable
              id="Party/PartyMasterModule-3"
              widths={Object.fromEntries(Object.entries({
                select: 42, serialNo: 52, partyCode: 145, firmName: 200, legalName: 180, tier: 112, company: 140,
                parentFirm: 145, constitution: 125, contactPerson: 165, mobile: 135, email: 200, state: 115, district: 120, tehsilCity: 145, gstin: 140,
                pan: 125, billingRoute: 150, securityDeposit: 140, productCategory: 160, onboardingStage: 145, accountStatus: 120, actions: 125
              }).filter(([key]) => key === 'select' || visibleColumns[key] !== false))}
              view={reportTableView}
              mobileEmptyState={
                <div className="py-4 text-center text-muted">
                  <div className="text-[15.5px] font-bold text-ink mb-1.5">
                    No Channel Partners match the selected filters
                  </div>
                  <div className="text-[12.5px] text-muted mb-3">
                    Try adjusting your search query, state, tier, or stage filters.
                  </div>
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="py-2 px-4 bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-solid border-sky-500/30 rounded-lg cursor-pointer text-xs font-bold"
                  >
                    Reset All Filters
                  </button>
                </div>
              }
              mobileCards={paginatedReportParties.map(p => {
                const isDist = p.party_type === 'Distributor';
                const isDealer = p.party_type === 'Dealer';
                const badgeInfo = getStageBadgeInfo(p);
                const isActive = p.final_status === 'Active' || p.party_status === 'Active';
                const isSelected = selectedPartyIds.includes(p.id);
                const parentDistName = p.parent_distributor?.firm_name || p.parent_distributor_name;
                const parentDlrName = p.parent_dealer?.firm_name || p.parent_dealer_name;
                const parentCombined = isDist
                  ? 'Top Regional Hub'
                  : isDealer
                  ? (parentDistName || 'Direct Swan Territory')
                  : (parentDlrName || parentDistName || 'Assigned Dealer');
                const commTerms = (p.party_commercial_terms && p.party_commercial_terms[0]) || {};
                const secDepositVal = p.security_deposit_amount ?? commTerms.security_deposit_amount;
                const secModeVal = p.security_mode || commTerms.security_mode || 'Cheque';
                const productCategoryVal = p.product_category || p.product_authorizations?.[0]?.product_category || p.order_category || 'All Implements';
                const code = p.distributor_code || p.dealer_code || p.sub_dealer_code || p.party_universal_code || 'UNASSIGNED';
                const comp = (p.our_company === 'NSTL' || p.our_company === 'NSTLP') ? 'NSTLP' : (p.our_company || 'NSMLR');
                const contactEntries = buildPartyContactEntries(p);
                const firstPhone = contactEntries.flatMap(e => e.phones)[0] || p.primary_mobile || p.biz_contact_no_1 || '';
                const phoneDigits = String(firstPhone).replace(/\D/g, '');
                const routeLabel = p.billing_route_type === 'DIRECT_COMPANY_BILLING'
                  ? 'Direct Company'
                  : p.billing_route_type === 'DEALER_BILLED'
                  ? 'Dealer Billed'
                  : 'Dist Billed';
                const depositLabel = secDepositVal !== undefined && secDepositVal !== null && secDepositVal !== '' && Number(secDepositVal) > 0
                  ? `₹${Number(secDepositVal).toLocaleString('en-IN')}`
                  : '-';

                return {
                  key: p.id,
                  title: p.firm_name || p.legal_name || 'Channel Partner',
                  selected: isSelected,
                  checkbox: (
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => handleToggleSelectParty(p.id)}
                      aria-label={`Select ${p.firm_name}`}
                      className="cursor-pointer w-[18px] h-[18px] border border-solid border-line-strong rounded accent-accent"
                    />
                  ),
                  badges: (
                    <>
                      <MobileCopyId
                        value={code}
                        className={isDist ? 'text-sky-600 dark:text-sky-400' : isDealer ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}
                      />
                      <span className={`text-[10.5px] font-bold px-1.5 py-0.5 rounded border border-solid ${
                        isDist
                          ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25'
                          : isDealer
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25'
                      }`}>
                        {p.party_type}
                      </span>
                      <span className={`text-[10.5px] font-extrabold px-1.5 py-0.5 rounded border border-solid ${
                        comp === 'NSTLP'
                          ? 'bg-pink-500/15 text-pink-700 dark:text-pink-300 border-pink-500/35'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35'
                      }`}>
                        {comp}
                      </span>
                    </>
                  ),
                  statusBadge: renderOperationalStatusBadge(p),
                  subtitle: `${routeLabel} • ${badgeInfo.label}`,
                  metaLeft: (
                    <span className="inline-flex items-center gap-1">
                      <MapPin size={12} className="text-emerald-500 shrink-0" />
                      {p.district_name || '-'}{p.state_name ? `, ${p.state_name}` : ''}
                    </span>
                  ),
                  metaRight: depositLabel !== '-' ? `Deposit ${depositLabel}` : firstPhone ? <MaskedPhoneDisplay phone={firstPhone} size="sm" /> : null,
                  details: [
                    { label: 'Legal Name', value: p.legal_name || '-' },
                    { label: 'Parent Hub', value: parentCombined },
                    { label: 'Contact Person', value: p.contact_person_name_1 || p.owner_name || '-' },
                    { label: 'Email', value: p.biz_email_1 || p.official_email || '-' },
                    { label: 'GSTIN', value: p.gstin || '-' },
                    { label: 'PAN', value: p.pan || '-' },
                    { label: 'Security Deposit', value: depositLabel !== '-' ? `${depositLabel}${secModeVal ? ` (${secModeVal})` : ''}` : '-' },
                    { label: 'Product Category', value: productCategoryVal },
                    { label: 'Location', value: `${p.city_village || p.tehsil || '-'} • ${p.district_name || '-'}, ${p.state_name || 'Punjab'}`, wide: true },
                    {
                      label: 'Contacts',
                      value: contactEntries.length > 0 ? (
                        <div className="flex flex-col gap-1">
                          {contactEntries.map(entry => (
                            <div key={entry.tag} className="flex items-center gap-1 flex-wrap text-[11.5px] tabular-nums">
                              <span
                                style={{ background: `${entry.color}20`, color: entry.color, borderColor: `${entry.color}40` }}
                                className="text-[10px] font-extrabold px-1 py-0.5 rounded border border-solid shrink-0 leading-none"
                              >
                                {entry.tag}
                              </span>
                              {entry.phones.map(num => (
                                <MaskedPhoneDisplay key={`${entry.tag}-${num}`} phone={num} size="sm" />
                              ))}
                            </div>
                          ))}
                        </div>
                      ) : '-',
                      wide: true,
                    },
                  ],
                  primaryActions: [
                    {
                      key: 'view360',
                      label: '360° Profile',
                      icon: Eye,
                      primary: true,
                      onClick: () => open360Modal(p),
                    },
                    !isActive ? {
                      key: 'resume',
                      label: 'Resume',
                      icon: Sparkles,
                      onClick: () => resumeWizard(p),
                    } : {
                      key: 'followup',
                      label: 'Followup',
                      icon: Phone,
                      onClick: () => {
                        if (onNavigateToChannelOps) onNavigateToChannelOps('order_followup');
                        else if (onSubTabChange) onSubTabChange('order_followup');
                      },
                    },
                  ],
                  moreActions: [
                    ...(phoneDigits.length >= 10 ? [{
                      key: 'call',
                      label: 'Call Partner',
                      sublabel: firstPhone,
                      icon: Phone,
                      onClick: () => { window.location.href = `tel:${phoneDigits.slice(-10)}`; },
                    }] : []),
                    {
                      key: 'delete',
                      label: 'Delete Partner',
                      sublabel: p.firm_name,
                      icon: Trash2,
                      danger: true,
                      onClick: () => handleDeleteParty(p),
                    },
                  ],
                };
              })}
            >
              {grid => <table data-column-resize-managed="true" style={{ width: '100%', minWidth: grid.minWidth }} className="border-collapse text-left text-[13.5px]">
                {grid.columns}
              <thead className="sticky top-0 z-20 bg-raised">
                <tr className="bg-raised border-0 border-b border-solid border-line text-muted">
                  {/* Selection Checkbox */}
                  <th className="py-3 px-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={isAllReportSelected}
                      onChange={handleToggleSelectAllReport}
                      title="Select all partners on this page"
                      className="cursor-pointer w-[15px] h-[15px] border border-solid border-line-strong rounded accent-accent"
                    />
                    {grid.handle('select')}
                  </th>

                  {/* 1. S.No */}
                  {visibleColumns.serialNo !== false && <th className="py-3 px-2.5 text-center">#{grid.handle('serialNo')}</th>}

                  {/* 2. Party Code */}
                  {visibleColumns.partyCode !== false && <th className="py-3 px-3.5">Party Code{grid.handle('partyCode')}</th>}

                  {/* 3. Firm Name */}
                  {visibleColumns.firmName !== false && <th className="py-3 px-4">Firm Name{grid.handle('firmName')}</th>}

                  {/* 4. Legal Name */}
                  {visibleColumns.legalName !== false && <th className="py-3 px-3.5">Legal Name{grid.handle('legalName')}</th>}

                  {/* 5. Tier */}
                  {visibleColumns.tier !== false && <th className="py-3 px-3.5">Tier{grid.handle('tier')}</th>}

                  {/* 6. Company */}
                  {visibleColumns.company !== false && <th className="py-3 px-3 text-center">Company{grid.handle('company')}</th>}

                  {/* 7. Parent Hub */}
                  {visibleColumns.parentFirm !== false && <th className="py-3 px-3.5">Parent Hub{grid.handle('parentFirm')}</th>}

                  {/* 8. Constitution */}
                  {visibleColumns.constitution !== false && <th className="py-3 px-3.5">Constitution{grid.handle('constitution')}</th>}

                  {/* 9. Contact Person */}
                  {visibleColumns.contactPerson !== false && <th className="py-3 px-3.5">Contact Person{grid.handle('contactPerson')}</th>}

                  {/* 10. Mobile */}
                  {visibleColumns.mobile !== false && <th className="py-3 px-3.5">Mobile{grid.handle('mobile')}</th>}

                  {/* 11. Email */}
                  {visibleColumns.email !== false && <th className="py-3 px-3.5">Email{grid.handle('email')}</th>}

                  {/* 12. State */}
                  {visibleColumns.state !== false && <th className="py-3 px-3.5">State{grid.handle('state')}</th>}

                  {/* 13. District */}
                  {visibleColumns.district !== false && <th className="py-3 px-3.5">District{grid.handle('district')}</th>}

                  {/* 14. Location Name */}
                  {visibleColumns.tehsilCity !== false && <th className="py-3 px-3.5">Location Name{grid.handle('tehsilCity')}</th>}

                  {/* 15. GSTIN */}
                  {visibleColumns.gstin !== false && <th className="py-3 px-3.5">GSTIN{grid.handle('gstin')}</th>}

                  {/* 16. PAN */}
                  {visibleColumns.pan !== false && <th className="py-3 px-3.5">PAN{grid.handle('pan')}</th>}

                  {/* 17. Billing Route */}
                  {visibleColumns.billingRoute !== false && <th className="py-3 px-3.5">Billing Route{grid.handle('billingRoute')}</th>}

                  {/* 18. Security Deposit */}
                  {visibleColumns.securityDeposit !== false && <th className="py-3 px-3.5">Security Deposit{grid.handle('securityDeposit')}</th>}

                  {/* 19. Product Category */}
                  {visibleColumns.productCategory !== false && <th className="py-3 px-3.5">Product Category{grid.handle('productCategory')}</th>}

                  {/* 20. Onboarding Stage */}
                  {visibleColumns.onboardingStage !== false && <th className="py-3 px-3.5">Stage{grid.handle('onboardingStage')}</th>}

                  {/* 21. Account Status */}
                  {visibleColumns.accountStatus !== false && <th className="py-3 px-3.5 text-center">Status{grid.handle('accountStatus')}</th>}

                  {/* 22. Actions */}
                  {visibleColumns.actions !== false && <th className="py-3 px-2.5 text-center">Actions{grid.handle('actions')}</th>}
                </tr>
              </thead>
              <tbody>
                {paginatedReportParties.length === 0 ? (
                  <tr>
                    <td colSpan={grid.count} className="py-12 px-6 text-center text-muted">
                      <div className="text-[17px] font-semibold text-ink mb-2">
                        No Channel Partners match the selected filters
                      </div>
                      <div className="text-[13px] text-muted mb-2">
                        Try adjusting your search query, state, tier, or stage filters.
                      </div>
                      <button
                        type="button"
                        onClick={handleResetFilters}
                        className="py-[7px] px-4 bg-sky-500/15 hover:bg-sky-500/25 text-sky-700 dark:text-sky-300 border border-solid border-sky-500/30 rounded-md cursor-pointer text-[13px] font-semibold transition-colors"
                      >
                        Reset All Filters
                      </button>
                    </td>
                  </tr>
                ) : (
                  paginatedReportParties.map((p, idx) => {
                    const isDist = p.party_type === 'Distributor';
                    const isDealer = p.party_type === 'Dealer';
                    const isSubDealer = p.party_type === 'Sub-Dealer';
                    const badgeInfo = getStageBadgeInfo(p);
                    const isActive = p.final_status === 'Active' || p.party_status === 'Active';
                    const isSelected = selectedPartyIds.includes(p.id);
                    const sNo = (validReportCurrentPage - 1) * effectiveReportPageSize + idx + 1;

                    // Parent Hub Name
                    const parentDistName = p.parent_distributor?.firm_name || p.parent_distributor_name;
                    const parentDlrName = p.parent_dealer?.firm_name || p.parent_dealer_name;
                    const parentCombined = isDist
                      ? 'Top Regional Hub'
                      : isDealer
                      ? (parentDistName || 'Direct Swan Territory')
                      : (parentDlrName || parentDistName || 'Assigned Dealer');

                    // Commercial & Security Deposit
                    const commTerms = (p.party_commercial_terms && p.party_commercial_terms[0]) || {};
                    const secDepositVal = p.security_deposit_amount ?? commTerms.security_deposit_amount;
                    const secModeVal = p.security_mode || commTerms.security_mode || 'Cheque';

                    // Product Category
                    const productCategoryVal = p.product_category || p.product_authorizations?.[0]?.product_category || p.order_category || 'All Implements';

                    // Party Code
                    const code = p.distributor_code || p.dealer_code || p.sub_dealer_code || p.party_universal_code || 'UNASSIGNED';

                    return (
                      <tr
                        key={p.id}
                        className={`border-0 border-b border-solid border-line transition-colors hover:bg-raised/60 ${
                          isSelected ? 'bg-blue-500/10' : 'bg-transparent'
                        }`}
                      >
                        {/* Checkbox */}
                        <td className="py-2.5 px-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectParty(p.id)}
                            className="cursor-pointer w-[15px] h-[15px] border border-solid border-line-strong rounded accent-accent"
                          />
                        </td>

                        {/* 1. S.No */}
                        {visibleColumns.serialNo !== false && (
                          <td className="py-2.5 px-2.5 text-center text-muted font-semibold tabular-nums">
                            {sNo}
                          </td>
                        )}

                        {/* 2. Party Code */}
                        {visibleColumns.partyCode !== false && (
                          <td className={`py-2.5 px-3.5 font-mono font-extrabold tabular-nums ${
                            isDist ? 'text-sky-600 dark:text-sky-400' : isDealer ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                          }`}>
                            {code}
                          </td>
                        )}

                        {/* 3. Firm Name */}
                        {visibleColumns.firmName !== false && (
                          <td className="py-2.5 px-4 font-bold text-ink">
                            {p.firm_name}
                          </td>
                        )}

                        {/* 4. Legal Name */}
                        {visibleColumns.legalName !== false && (
                          <td className="py-2.5 px-3.5 text-muted">
                            {p.legal_name || '-'}
                          </td>
                        )}

                        {/* 5. Tier */}
                        {visibleColumns.tier !== false && (
                          <td className="py-2.5 px-3.5">
                            <span className={`inline-block text-[11.5px] font-bold px-1.5 py-0.5 rounded border border-solid whitespace-nowrap ${
                              isDist
                                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25'
                                : isDealer
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25'
                            }`}>
                              {isDist ? '👑 Distributor' : isDealer ? '🏪 Dealer' : '🛒 Sub-Dealer'}
                            </span>
                          </td>
                        )}

                        {/* 6. Company */}
                        {visibleColumns.company !== false && (
                          <td className="py-2.5 px-3 text-center">
                            <span className={`inline-block text-[11px] font-extrabold px-1.5 py-0.5 rounded border border-solid ${
                              (p.our_company === 'NSTL' || p.our_company === 'NSTLP')
                                ? 'bg-pink-500/15 text-pink-700 dark:text-pink-300 border-pink-500/35'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35'
                            }`}>
                              {(p.our_company === 'NSTL' || p.our_company === 'NSTLP') ? 'NSTLP' : (p.our_company || 'NSMLR')}
                            </span>
                          </td>
                        )}

                        {/* 7. Parent Hub */}
                        {visibleColumns.parentFirm !== false && (
                          <td className={`py-2.5 px-3.5 ${isDist ? 'text-sky-600 dark:text-sky-400' : 'text-muted'}`}>
                            {parentCombined}
                          </td>
                        )}

                        {/* 8. Constitution */}
                        {visibleColumns.constitution !== false && (
                          <td className="py-2.5 px-3.5 text-muted text-[12.5px]">
                            {p.constitution_type || 'PROPRIETORSHIP'}
                          </td>
                        )}

                        {/* 9. Contact Person */}
                        {visibleColumns.contactPerson !== false && (
                          <td className="py-2.5 px-3.5 text-ink">
                            {p.contact_person_name_1 || p.owner_name || '-'}
                          </td>
                        )}

                        {/* 10. Mobile */}
                        {visibleColumns.mobile !== false && (
                          <td className="py-2.5 px-3.5 tabular-nums">
                            {(() => {
                              const contactEntries = buildPartyContactEntries(p);
                              if (contactEntries.length === 0) return <span className="text-muted text-[12px]">-</span>;
                              return (
                                <div className="flex flex-col gap-1">
                                  {contactEntries.map(entry => (
                                    <div key={entry.tag} className="flex items-center gap-1 flex-wrap text-[11.5px] tabular-nums">
                                      <span
                                        style={{ background: `${entry.color}20`, color: entry.color, borderColor: `${entry.color}40` }}
                                        className="text-[9.5px] font-extrabold px-1 py-0.5 rounded border border-solid shrink-0 leading-none"
                                        title={`${entry.tag}: ${entry.name}`}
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
                        )}

                        {/* 11. Email */}
                        {visibleColumns.email !== false && (
                          <td className="py-2.5 px-3.5 text-muted text-[12.5px]">
                            {p.biz_email_1 || p.official_email || '-'}
                          </td>
                        )}

                        {/* 12. State */}
                        {visibleColumns.state !== false && (
                          <td className="py-2.5 px-3.5 text-ink">
                            {p.state_name || 'Punjab'}
                          </td>
                        )}

                        {/* 13. District */}
                        {visibleColumns.district !== false && (
                          <td className="py-2.5 px-3.5 text-muted">
                            {p.district_name || '-'}
                          </td>
                        )}

                        {/* 14. Location Name */}
                        {visibleColumns.tehsilCity !== false && (
                          <td className="py-2.5 px-3.5 text-muted">
                            {p.city_village || p.tehsil || '-'}
                          </td>
                        )}

                        {/* 15. GSTIN */}
                        {visibleColumns.gstin !== false && (
                          <td className={`py-2.5 px-3.5 font-mono tabular-nums ${p.gstin ? 'text-ink' : 'text-muted'}`}>
                            {p.gstin || '-'}
                          </td>
                        )}

                        {/* 16. PAN */}
                        {visibleColumns.pan !== false && (
                          <td className={`py-2.5 px-3.5 font-mono tabular-nums ${p.pan ? 'text-ink' : 'text-muted'}`}>
                            {p.pan || '-'}
                          </td>
                        )}

                        {/* 17. Billing Route */}
                        {visibleColumns.billingRoute !== false && (
                          <td className="py-2.5 px-3.5">
                            <span className={`inline-block text-[11.5px] font-bold px-1.5 py-0.5 rounded border border-solid whitespace-nowrap ${
                              p.billing_route_type === 'DIRECT_COMPANY_BILLING'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                                : p.billing_route_type === 'DEALER_BILLED'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25'
                                : 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/25'
                            }`}>
                              {p.billing_route_type === 'DIRECT_COMPANY_BILLING'
                                ? '🏢 Direct Company'
                                : p.billing_route_type === 'DEALER_BILLED'
                                ? '🏬 Dealer Billed'
                                : '👑 Dist Billed'}
                            </span>
                          </td>
                        )}

                        {/* 18. Security Deposit */}
                        {visibleColumns.securityDeposit !== false && (
                          <td className="py-2.5 px-3.5 tabular-nums">
                            {secDepositVal !== undefined && secDepositVal !== null && secDepositVal !== '' && Number(secDepositVal) > 0 ? (
                              <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                                ₹{Number(secDepositVal).toLocaleString('en-IN')}{secModeVal ? ` (${secModeVal})` : ''}
                              </span>
                            ) : (
                              <span className="text-muted">-</span>
                            )}
                          </td>
                        )}

                        {/* 19. Product Category */}
                        {visibleColumns.productCategory !== false && (
                          <td className="py-2.5 px-3.5">
                            <span className="inline-block text-[11.5px] font-semibold px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-solid border-violet-500/30">
                              📦 {productCategoryVal}
                            </span>
                          </td>
                        )}

                        {/* 20. Onboarding Stage */}
                        {visibleColumns.onboardingStage !== false && (
                          <td className="py-2.5 px-3.5">
                            <span
                              className="inline-block text-[11.5px] font-bold px-2 py-0.5 rounded-[5px] border border-solid"
                              style={{
                                background: badgeInfo.bg,
                                color: badgeInfo.color,
                                borderColor: `${badgeInfo.color}40`
                              }}
                            >
                              {badgeInfo.label}
                            </span>
                          </td>
                        )}

                        {/* 21. Account Status */}
                        {visibleColumns.accountStatus !== false && (
                          <td className="py-2.5 px-3.5 text-center">
                            {renderOperationalStatusBadge(p)}
                          </td>
                        )}

                        {/* 22. Compact Action Buttons */}
                        {visibleColumns.actions !== false && (
                          <td className="py-2 px-2.5 text-center w-[110px]">
                            <div className="inline-flex items-center gap-1.5 justify-center">
                              <button
                                type="button"
                                onClick={() => open360Modal(p)}
                                title={`Full 360° Profile: ${p.firm_name}`}
                                className="w-[30px] h-[30px] rounded-md bg-blue-600 hover:bg-blue-700 border-0 text-white inline-flex items-center justify-center cursor-pointer transition-colors"
                              >
                                <Eye size={14} />
                              </button>

                              {!isActive ? (
                                <button
                                  type="button"
                                  onClick={() => resumeWizard(p)}
                                  title={`Resume Onboarding: ${p.firm_name}`}
                                  className="w-[30px] h-[30px] rounded-md bg-emerald-500 hover:bg-emerald-600 border-0 text-white inline-flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <Sparkles size={14} />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (onNavigateToChannelOps) {
                                      onNavigateToChannelOps('order_followup');
                                    } else if (onSubTabChange) {
                                      onSubTabChange('order_followup');
                                    }
                                  }}
                                  title={`Channel Operations: Daily Order Followup for ${p.firm_name}`}
                                  className="w-[30px] h-[30px] rounded-md bg-emerald-600 hover:bg-emerald-700 border-0 text-white inline-flex items-center justify-center cursor-pointer transition-colors"
                                >
                                  <Phone size={14} />
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => handleDeleteParty(p)}
                                title={`Delete ${p.firm_name}`}
                                className="w-[30px] h-[30px] rounded-md bg-red-500/12 border border-solid border-red-500/35 text-red-600 dark:text-red-400 hover:bg-red-500 hover:text-white inline-flex items-center justify-center cursor-pointer transition-colors"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>}
            </PartyTable>

            {/* Sticky Floating Selection Action Bar */}
            {selectedPartyIds.length > 0 && (
              <div className="sticky bottom-4 z-40 my-3 mx-auto max-w-[620px] bg-surface/95 backdrop-blur-md border-[1.5px] border-solid border-blue-500 rounded-xl py-2.5 px-5 shadow-2xl flex items-center justify-between gap-2 text-ink">
                <div className="flex items-center gap-2 font-bold text-[14px]">
                  <span className="py-0.5 px-2 bg-blue-500 text-white rounded-md text-[13px] tabular-nums">
                    {selectedPartyIds.length}
                  </span>
                  <span>Channel Partners Selected</span>
                </div>
                <div className="flex gap-2 items-center">
                  {canExport && (
                    <button
                      type="button"
                      onClick={() => exportPartyReportCSV(true)}
                      className="py-[7px] px-3.5 bg-emerald-600 hover:bg-emerald-700 border-0 text-white rounded-md font-bold text-[12.5px] cursor-pointer inline-flex items-center gap-1.5 transition-colors tabular-nums"
                    >
                      <Download size={13} /> Export Selected ({selectedPartyIds.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedPartyIds([])}
                    className="py-[7px] px-3 bg-transparent hover:bg-raised border border-solid border-line-strong text-muted hover:text-ink rounded-md text-[12.5px] font-semibold cursor-pointer transition-colors"
                  >
                    Clear Selection
                  </button>
                </div>
              </div>
            )}

            {/* Unified Standard Bottom Page Navigation */}
            <StandardTablePagination
              currentPage={validReportCurrentPage}
              totalRecords={totalReportRecords}
              pageSize={reportPageSize === 'All' ? 100000 : Number(reportPageSize)}
              onPageChange={setReportCurrentPage}
              onPageSizeChange={setReportPageSize}
              className="rounded-b-[10px]"
            />
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB: CHANNEL HIERARCHY TREE (WHO IS UNDER WHOM VISUALIZER) */}
      {/* ========================================================= */}
      {activeTab === 'hierarchy_tree' && (
        <div>
          <div className="mb-2">
            <h3 className="m-0 text-xl font-extrabold text-ink">Channel Partner Hierarchy Visualizer</h3>
            <p className="text-muted text-[13.5px] mt-1 mb-0">
              Full visibility into which Distributors have which Dealers, and which Sub-Dealers belong to which Dealers.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            {activeDistributors.length === 0 ? (
              <div className="crm-saas-card py-4 px-3 text-center text-muted">
                No Distributors registered yet. Onboard a Distributor first via S00 ➔ S01.
              </div>
            ) : (
              activeDistributors.map(dist => {
                // Find all dealers under this distributor
                const dealersUnderDist = parties.filter(p => p.party_type === 'Dealer' && p.parent_distributor_id === dist.id);

                return (
                  <div key={dist.id} className="crm-saas-card border-[1.5px] border-solid border-sky-500/40 rounded-[14px] px-3 py-2.5 shadow-sm">
                    {/* Distributor Card Header */}
                    <div className="flex flex-wrap justify-between items-center border-0 border-b border-solid border-line pb-2 gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[20px]">👑</span>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[12.5px] font-extrabold text-sky-700 dark:text-sky-300 bg-sky-500/15 border border-solid border-sky-500/30 px-2 py-0.5 rounded tabular-nums">
                              {dist.distributor_code || dist.party_universal_code}
                            </span>
                            <span className="font-extrabold text-[17px] text-ink">{dist.firm_name}</span>
                          </div>
                          <div className="text-[12.5px] text-muted mt-0.5 flex items-center gap-1.5 flex-wrap tabular-nums">
                            <span>Owner: {dist.owner_name}</span>
                            <span>•</span>
                            <MaskedPhoneDisplay phone={dist.primary_mobile} size="sm" />
                            <span>• State: {dist.state_name || 'Punjab'}</span>
                          </div>
                        </div>
                      </div>

                      <div className="text-right">
                        <span className="text-[12px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 border border-solid border-emerald-500/30 px-2.5 py-1 rounded-md tabular-nums">
                          {dealersUnderDist.length} Mapped Dealers
                        </span>
                      </div>
                    </div>

                    {/* Mapped Dealers and their Sub-Dealers */}
                    <div className="mt-2 pl-6 border-0 border-l-2 border-dashed border-sky-500/35 flex flex-col gap-2">
                      {dealersUnderDist.length === 0 ? (
                        <div className="text-muted text-[13px] italic py-2">
                          No dealers currently mapped under this distributor.
                        </div>
                      ) : (
                        dealersUnderDist.map(dlr => {
                          // Find all sub-dealers under this dealer
                          const subDealersUnderDlr = parties.filter(p => p.party_type === 'Sub-Dealer' && p.parent_dealer_id === dlr.id);

                          return (
                            <div key={dlr.id} className="bg-canvas border border-solid border-emerald-500/30 rounded-[10px] px-3 py-2.5">
                              <div className="flex flex-wrap justify-between items-center gap-2">
                                <div className="flex flex-wrap items-center gap-2.5">
                                  <span className="text-[17px]">🏪</span>
                                  <div>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="text-[12px] font-extrabold text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 border border-solid border-emerald-500/30 px-2 py-0.5 rounded tabular-nums">
                                        {dlr.dealer_code || dlr.party_universal_code}
                                      </span>
                                      <span className="font-bold text-[15px] text-ink">{dlr.firm_name}</span>
                                      <span className={`text-[11.5px] font-semibold px-1.5 py-0.5 rounded border border-solid ${
                                        dlr.billing_route_type === 'DIRECT_COMPANY_BILLING'
                                          ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/25'
                                          : dlr.billing_route_type === 'DEALER_BILLED'
                                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25'
                                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                                      }`}>
                                        {dlr.billing_route_type === 'DIRECT_COMPANY_BILLING' ? 'Direct Swan' : (dlr.billing_route_type === 'DEALER_BILLED' ? 'Dealer Billed' : 'Distributor Billed')}
                                      </span>
                                    </div>
                                    <div className="text-[12.5px] text-muted flex items-center gap-1.5 flex-wrap mt-0.5 tabular-nums">
                                      <span>{dlr.owner_name}</span>
                                      <span>•</span>
                                      <MaskedPhoneDisplay phone={dlr.primary_mobile} size="sm" />
                                      <span>• Territory: {dlr.district_name || 'Territory'}</span>
                                    </div>
                                  </div>
                                </div>

                                <span className="text-[12px] text-amber-600 dark:text-amber-400 font-semibold tabular-nums">
                                  {subDealersUnderDlr.length} Sub-Dealers
                                </span>
                              </div>

                              {/* Nested Sub-Dealers */}
                              {subDealersUnderDlr.length > 0 && (
                                <div className="mt-2 pl-5 border-0 border-l-2 border-dotted border-amber-500/40 flex flex-col gap-2">
                                  {subDealersUnderDlr.map(sdl => (
                                    <div key={sdl.id} className="flex flex-wrap items-center gap-2 text-[13px] text-ink bg-amber-500/10 border border-solid border-amber-500/20 py-1.5 px-2.5 rounded-md tabular-nums">
                                      <span>🛒</span>
                                      <span className="font-extrabold text-amber-600 dark:text-amber-400 text-[12px]">{sdl.sub_dealer_code || sdl.party_universal_code}</span>
                                      <strong className="text-ink">{sdl.firm_name}</strong>
                                      <span className="text-muted text-[12.5px] inline-flex items-center gap-1.5">
                                        <span>({sdl.owner_name} •</span>
                                        <MaskedPhoneDisplay phone={sdl.primary_mobile} size="sm" />
                                        <span>)</span>
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* 360 DEGREE PROFILE & RELATIONSHIP AUDIT MODAL */}
      {/* ========================================================= */}
      {view360Party && (
        <div className="crm-saas-modal-backdrop z-[1000] p-2">
          <div className="crm-saas-modal px-3 py-2.5 w-full max-w-[960px] max-h-[calc(100dvh-16px)] overflow-y-auto text-ink">
            
            {/* 1. MODAL HEADER WITH BADGES & CLOSE */}
            <div className="flex justify-between items-start gap-2 border-0 border-b border-solid border-line pb-2 mb-2">
              <div className="min-w-0">
                <div className="flex gap-1.5 items-center flex-wrap mb-1.5">
                  {/* Channel / Universal Code */}
                  <span className="text-[12.5px] font-extrabold py-0.5 px-2.5 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 rounded-md border border-solid border-emerald-500/30 font-mono tabular-nums">
                    {view360Party.distributor_code || view360Party.dealer_code || view360Party.sub_dealer_code || view360Party.party_universal_code || 'UNASSIGNED'}
                  </span>
                  
                  {/* Party Tier */}
                  <span className={`text-[12px] font-extrabold py-0.5 px-2.5 rounded-md border border-solid ${
                    view360Party.party_type === 'Distributor'
                      ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/25'
                      : view360Party.party_type === 'Dealer'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25'
                  }`}>
                    {view360Party.party_type === 'Distributor' ? '👑 Level 1: Distributor' : view360Party.party_type === 'Dealer' ? '🏪 Level 2: Dealer' : '🛒 Level 3: Sub-Dealer'}
                  </span>

                  {/* Our Company Badge */}
                  <span className={`text-[12px] font-extrabold py-0.5 px-2 rounded-md border border-solid ${
                    (view360Party.our_company === 'NSTL' || view360Party.our_company === 'NSTLP')
                      ? 'bg-pink-500/15 text-pink-700 dark:text-pink-300 border-pink-500/25'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25'
                  }`}>
                    {(view360Party.our_company === 'NSTL' || view360Party.our_company === 'NSTLP') ? 'NSTLP' : (view360Party.our_company || 'NSMLR')}
                  </span>

                  {/* Operational Status */}
                  {renderOperationalStatusBadge(view360Party)}

                  {/* Onboarding Stage */}
                  {view360Party.onboarding_stage && (
                    <span className="text-[11.5px] font-semibold py-0.5 px-2 bg-raised text-muted rounded-md border border-solid border-line tabular-nums">
                      Stage: {view360Party.onboarding_stage}
                    </span>
                  )}
                </div>

                <h2 className="text-2xl font-extrabold my-0.5 mx-0 text-ink">
                  {view360Party.firm_name}
                </h2>
                {view360Party.legal_name && view360Party.legal_name !== view360Party.firm_name && (
                  <div className="text-[13.5px] text-muted">
                    Legal Registered Name: <strong className="text-ink">{view360Party.legal_name}</strong>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => { setView360Party(null); setParty360Data(null); }}
                className="crm-saas-btn-secondary inline-flex items-center gap-1.5 py-2 px-4 bg-raised border border-solid border-line rounded-lg text-ink font-bold text-[13px] cursor-pointer shrink-0 transition-colors"
              >
                <X size={16} /> Close
              </button>
            </div>

            {/* 2. STRICT CHANNEL HIERARCHY CHAIN */}
            <div className="bg-canvas px-3 py-2.5 rounded-xl mb-2 border border-solid border-line">
              <div className="text-[11.5px] text-accent font-extrabold uppercase tracking-wide mb-1.5">
                Channel Hierarchy Chain (Who Under Whom)
              </div>
              <div className="text-[15.5px] font-bold flex items-center gap-2 flex-wrap">
                {view360Party.party_type === 'Distributor' ? (
                  <div className="flex items-center gap-1.5 text-accent">
                    <span className="text-[19px]">👑</span>
                    <span>{view360Party.firm_name}</span>
                    <span className="text-[12.5px] text-muted font-medium">(Master Regional Hub)</span>
                  </div>
                ) : view360Party.party_type === 'Dealer' ? (
                  <>
                    <span className="text-accent">
                      👑 {view360Party.parent_distributor?.firm_name || view360Party.parent_distributor_name || 'Swan Direct / Open Territory'}
                    </span>
                    <ArrowRight size={14} className="text-muted" />
                    <span className="text-emerald-600 dark:text-emerald-400">🏪 {view360Party.firm_name}</span>
                  </>
                ) : (
                  <>
                    {(view360Party.parent_distributor?.firm_name || view360Party.parent_distributor_name) && (
                      <>
                        <span className="text-accent" title="Master Distributor">
                          👑 {view360Party.parent_distributor?.firm_name || view360Party.parent_distributor_name}
                        </span>
                        <ArrowRight size={14} className="text-muted" />
                      </>
                    )}
                    <span className="text-emerald-600 dark:text-emerald-400" title="Parent Dealer">
                      🏪 {view360Party.parent_dealer?.firm_name || view360Party.parent_dealer_name || 'Parent Dealer'}
                    </span>
                    <ArrowRight size={14} className="text-muted" />
                    <span className="text-amber-600 dark:text-amber-400">🛒 {view360Party.firm_name}</span>
                  </>
                )}
              </div>
            </div>

            {/* 3. FIRM & TAX IDENTIFICATION + REGISTERED LOCATION */}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] gap-2 mb-2">
              {/* Firm Master Details */}
              <div className="bg-canvas px-3 py-2.5 rounded-xl border border-solid border-line">
                <div className="text-[13px] font-extrabold text-accent mb-2 flex items-center gap-1.5">
                  <Building2 size={16} /> Firm &amp; Tax Identification
                </div>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,170px),1fr))] gap-2.5 text-[13px]">
                  <div>
                    <span className="text-muted block text-[11.5px]">Constitution Type</span>
                    <strong className="text-ink">{view360Party.constitution_type || 'PROPRIETORSHIP'}</strong>
                  </div>
                  <div>
                    <span className="text-muted block text-[11.5px]">Operating Company</span>
                    <strong className={(view360Party.our_company === 'NSTL' || view360Party.our_company === 'NSTLP') ? 'text-pink-600 dark:text-pink-400' : 'text-amber-600 dark:text-amber-400'}>
                      {(view360Party.our_company === 'NSTL' || view360Party.our_company === 'NSTLP') ? 'NSTLP' : (view360Party.our_company || 'NSMLR')}
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted block text-[11.5px]">GSTIN</span>
                    <span className="text-accent font-mono font-bold tabular-nums">
                      {view360Party.gstin || 'NOT REGISTERED'}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted block text-[11.5px]">PAN Number</span>
                    <span className="text-amber-600 dark:text-amber-400 font-mono font-bold tabular-nums">
                      {view360Party.pan || '-'}
                    </span>
                  </div>
                  {view360Party.cin && (
                    <div>
                      <span className="text-muted block text-[11.5px]">CIN</span>
                      <span className="text-ink font-mono tabular-nums">{view360Party.cin}</span>
                    </div>
                  )}
                  {view360Party.udyam_number && (
                    <div>
                      <span className="text-muted block text-[11.5px]">Udyam No</span>
                      <span className="text-ink font-mono tabular-nums">{view360Party.udyam_number}</span>
                    </div>
                  )}
                  <div>
                    <span className="text-muted block text-[11.5px]">Source of Origin</span>
                    <span className="text-muted">{view360Party.acquisition_source || 'Direct Onboarding'}</span>
                  </div>
                  <div>
                    <span className="text-muted block text-[11.5px]">Created Date (IST)</span>
                    <span className="text-muted tabular-nums">
                      {view360Party.created_at ? new Date(view360Party.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '-'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Registered Address & Location Master */}
              <div className="bg-canvas px-3 py-2.5 rounded-xl border border-solid border-line">
                <div className="text-[13px] font-extrabold text-emerald-600 dark:text-emerald-400 mb-2 flex items-center gap-1.5">
                  <MapPin size={16} /> Registered Address &amp; Geography
                </div>
                <div className="text-[13px] flex flex-col gap-2">
                  <div>
                    <span className="text-muted block text-[11.5px]">Premises / Street Address</span>
                    <strong className="text-ink">{view360Party.address || 'Address on file'}</strong>
                  </div>
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,170px),1fr))] gap-2.5 mt-0.5">
                    <div>
                      <span className="text-muted block text-[11.5px]">State</span>
                      <strong className="text-accent">{view360Party.state_name || 'Punjab'}</strong>
                    </div>
                    <div>
                      <span className="text-muted block text-[11.5px]">Primary District</span>
                      <strong className="text-ink">{view360Party.district_name || '-'}</strong>
                    </div>
                    <div>
                      <span className="text-muted block text-[11.5px]">Tehsil / Taluka</span>
                      <span className="text-ink">{view360Party.tehsil || '-'}</span>
                    </div>
                    <div>
                      <span className="text-muted block text-[11.5px]">Location Name &amp; Pin</span>
                      <span className="text-ink tabular-nums">
                        {view360Party.city_village || '-'} {view360Party.pincode ? `(${view360Party.pincode})` : ''}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* 4. COMPLETE CONTACT CHANNELS ("Firm & Contact Details sara data aaye") */}
            <div className="bg-canvas px-3 py-2.5 rounded-xl mb-2 border border-solid border-line">
              <div className="text-[13.5px] font-extrabold text-amber-600 dark:text-amber-400 mb-2 flex items-center gap-1.5">
                <Phone size={16} /> Complete Contact Channels &amp; Personnel Records
              </div>

              {/* Grid with 4 Cards: Official Channels + Contact Persons 1, 2, 3 */}
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-2">
                
                {/* Card A: Official Business Channels */}
                <div className="bg-surface border border-solid border-line rounded-[10px] px-3 py-2.5">
                  <div className="text-[12px] font-extrabold text-accent uppercase mb-2 flex items-center gap-1.5">
                    🏢 Official Business Channels
                  </div>
                  <div className="text-[12.5px] flex flex-col gap-1.5">
                    <div className="flex items-start gap-1.5 flex-wrap tabular-nums">
                      <span className="text-muted text-[11.5px]">Biz Contact:</span>
                      <div className="flex flex-col gap-1">
                        {getPartyContactGroupPhones(view360Party, 'BIZ').map(num => (
                          <MaskedPhoneDisplay key={`biz-${num}`} phone={num} size="sm" />
                        ))}
                        {getPartyContactGroupPhones(view360Party, 'BIZ').length === 0 && (
                          <span className="text-muted text-[11.5px]">-</span>
                        )}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted text-[11.5px]">Official Email 1:</span>{' '}
                      <span className="text-accent break-all">{view360Party.biz_email_1 || view360Party.official_email || '-'}</span>
                    </div>
                    {view360Party.biz_email_2 && (
                      <div>
                        <span className="text-muted text-[11.5px]">Official Email 2:</span>{' '}
                        <span className="text-accent break-all">{view360Party.biz_email_2}</span>
                      </div>
                    )}
                    {(view360Party.biz_alt_email_1 || view360Party.biz_alt_email_2) && (
                      <div>
                        <span className="text-muted text-[11.5px]">Alt Biz Email(s):</span>{' '}
                        <span className="text-muted break-all">{[view360Party.biz_alt_email_1, view360Party.biz_alt_email_2].filter(Boolean).join(', ')}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Card B: Contact Person 1 (Primary Key Person / Owner) */}
                <div className="bg-surface border border-solid border-line rounded-[10px] px-3 py-2.5">
                  <div className="text-[12px] font-extrabold text-emerald-600 dark:text-emerald-400 uppercase mb-2 flex items-center gap-1.5">
                    👤 Contact Person 1 (Primary / Owner)
                  </div>
                  <div className="text-[12.5px] flex flex-col gap-1.5">
                    <div>
                      <span className="text-muted text-[11.5px]">Name:</span>{' '}
                      <strong className="text-ink">{view360Party.contact_person_name_1 || view360Party.owner_name || 'Principal'}</strong>
                    </div>
                    <div className="flex items-start gap-1.5 flex-wrap tabular-nums">
                      <span className="text-muted text-[11.5px]">Mobile:</span>
                      <div className="flex flex-col gap-1">
                        {getPartyContactGroupPhones(view360Party, 'CP1').map(num => (
                          <MaskedPhoneDisplay key={`cp1-${num}`} phone={num} size="sm" />
                        ))}
                        {getPartyContactGroupPhones(view360Party, 'CP1').length === 0 && (
                          <span className="text-muted text-[11.5px]">-</span>
                        )}
                      </div>
                    </div>
                    {(view360Party.contact_email_1_2 || view360Party.contact_alt_email_1_1) && (
                      <div>
                        <span className="text-muted text-[11.5px]">Email:</span>{' '}
                        <span className="text-accent break-all">{[view360Party.contact_email_1_2, view360Party.contact_alt_email_1_1].filter(Boolean).join(', ')}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Card C: Contact Person 2 (Partner / General Manager) */}
                <div className="bg-surface border border-solid border-line rounded-[10px] px-3 py-2.5">
                  <div className="text-[12px] font-extrabold text-amber-600 dark:text-amber-400 uppercase mb-2 flex items-center gap-1.5">
                    👤 Contact Person 2 (Partner / Manager)
                  </div>
                  {view360Party.contact_person_name_2 || getPartyContactGroupPhones(view360Party, 'CP2').length > 0 ? (
                    <div className="text-[12.5px] flex flex-col gap-1.5">
                      <div>
                        <span className="text-muted text-[11.5px]">Name:</span>{' '}
                        <strong className="text-ink">{view360Party.contact_person_name_2 || '-'}</strong>
                      </div>
                      <div className="flex items-start gap-1.5 flex-wrap tabular-nums">
                        <span className="text-muted text-[11.5px]">Mobile:</span>
                        <div className="flex flex-col gap-1">
                          {getPartyContactGroupPhones(view360Party, 'CP2').map(num => (
                            <MaskedPhoneDisplay key={`cp2-${num}`} phone={num} size="sm" />
                          ))}
                          {getPartyContactGroupPhones(view360Party, 'CP2').length === 0 && (
                            <span className="text-muted text-[11.5px]">-</span>
                          )}
                        </div>
                      </div>
                      {(view360Party.contact_email_2_2 || view360Party.contact_alt_email_2_1) && (
                        <div>
                          <span className="text-muted text-[11.5px]">Email:</span>{' '}
                          <span className="text-accent break-all">{view360Party.contact_email_2_2 || view360Party.contact_alt_email_2_1}</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-[12.5px] text-muted italic py-2">
                      No secondary contact person recorded.
                    </div>
                  )}
                </div>

                {/* Card D: Contact Person 3 (Accountant / Operations) */}
                <div className="bg-surface border border-solid border-line rounded-[10px] px-3 py-2.5">
                  <div className="text-[12px] font-extrabold text-violet-600 dark:text-violet-400 uppercase mb-2 flex items-center gap-1.5">
                    👤 Contact Person 3 (Accounts / Ops)
                  </div>
                  {view360Party.contact_person_name_3 || getPartyContactGroupPhones(view360Party, 'CP3').length > 0 ? (
                    <div className="text-[12.5px] flex flex-col gap-1.5">
                      <div>
                        <span className="text-muted text-[11.5px]">Name:</span>{' '}
                        <strong className="text-ink">{view360Party.contact_person_name_3 || '-'}</strong>
                      </div>
                      <div className="flex items-start gap-1.5 flex-wrap tabular-nums">
                        <span className="text-muted text-[11.5px]">Mobile:</span>
                        <div className="flex flex-col gap-1">
                          {getPartyContactGroupPhones(view360Party, 'CP3').map(num => (
                            <MaskedPhoneDisplay key={`cp3-${num}`} phone={num} size="sm" />
                          ))}
                          {getPartyContactGroupPhones(view360Party, 'CP3').length === 0 && (
                            <span className="text-muted text-[11.5px]">-</span>
                          )}
                        </div>
                      </div>
                      {(view360Party.contact_email_3_1 || view360Party.contact_email_3_2) && (
                        <div>
                          <span className="text-muted text-[11.5px]">Email:</span>{' '}
                          <span className="text-accent break-all">{view360Party.contact_email_3_1 || view360Party.contact_email_3_2}</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-[12.5px] text-muted italic py-2">
                      No tertiary contact person recorded.
                    </div>
                  )}
                </div>

              </div>
            </div>

            {/* 5. COMMERCIAL SECURITY TERMS & BILLING (NO CREDIT LIMIT / SANCTIONED LIMIT AS REQUESTED) */}
            <div className="bg-canvas px-3 py-2.5 rounded-xl mb-2 border border-solid border-line">
              <div className="text-[13.5px] font-extrabold text-emerald-600 dark:text-emerald-400 mb-2 flex items-center gap-1.5">
                <DollarSign size={16} /> Commercial Terms, Security Deposit &amp; Billing Route
              </div>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-2 text-[13px]">
                {/* Billing Route */}
                <div className="bg-surface p-3 rounded-lg border border-solid border-line">
                  <span className="text-muted block text-[11.5px]">Configured Billing Route</span>
                  <strong className={`text-[14px] block mt-0.5 ${
                    view360Party.billing_route_type === 'DIRECT_COMPANY_BILLING'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : view360Party.billing_route_type === 'DEALER_BILLED'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-accent'
                  }`}>
                    {view360Party.billing_route_type === 'DIRECT_COMPANY_BILLING'
                      ? '🏢 Direct Company Billing'
                      : view360Party.billing_route_type === 'DEALER_BILLED'
                      ? '🏬 Dealer Billed'
                      : '👑 Distributor Billed'}
                  </strong>
                </div>

                {/* Security Deposit Amount */}
                <div className="bg-surface p-3 rounded-lg border border-solid border-line">
                  <span className="text-muted block text-[11.5px]">Security Deposit Amount</span>
                  <strong className="text-emerald-600 dark:text-emerald-400 text-[16.5px] block mt-0.5 tabular-nums">
                    ₹{Number(view360Party.security_deposit_amount || 0).toLocaleString('en-IN')}
                  </strong>
                </div>

                {/* Security Mode & Receipt */}
                <div className="bg-surface p-3 rounded-lg border border-solid border-line">
                  <span className="text-muted block text-[11.5px]">Payment Mode &amp; Voucher</span>
                  <div className="mt-0.5">
                    <strong className="text-ink">{view360Party.security_mode || 'Cheque'}</strong>
                    {view360Party.receipt_no && (
                      <span className="text-muted text-[12px] block">
                        Receipt: <span className="text-accent font-mono tabular-nums">{view360Party.receipt_no}</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Deposit Date */}
                <div className="bg-surface p-3 rounded-lg border border-solid border-line">
                  <span className="text-muted block text-[11.5px]">Security Deposit Date</span>
                  <strong className="text-ink block mt-0.5 tabular-nums">
                    {view360Party.security_deposit_date || '-'}
                  </strong>
                </div>

                {/* Distributor Margin */}
                <div className="bg-surface p-3 rounded-lg border border-solid border-line">
                  <span className="text-muted block text-[11.5px]">Distributor Commission %</span>
                  <strong className="text-amber-600 dark:text-amber-400 text-[15px] block mt-0.5 tabular-nums">
                    {view360Party.distributor_commission_percent ?? 2.5}%
                  </strong>
                </div>

                {/* 1st Billing Milestone */}
                <div className="bg-surface p-3 rounded-lg border border-solid border-line">
                  <span className="text-muted block text-[11.5px]">1st Billing Milestone</span>
                  <div className="mt-0.5">
                    {view360Party.billing_first_amount ? (
                      <div className="tabular-nums">
                        <strong className="text-accent">₹{Number(view360Party.billing_first_amount).toLocaleString('en-IN')}</strong>
                        <span className="text-[12px] text-muted ml-1.5">
                          ({view360Party.billing_first_status || 'Pending'})
                        </span>
                        {view360Party.billing_first_date && (
                          <div className="text-[11.5px] text-muted">Date: {view360Party.billing_first_date}</div>
                        )}
                      </div>
                    ) : (
                      <span className="text-muted">Pending 1st Order Dispatch</span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* 6. PRODUCTS AUTHORIZATION & TERRITORY JURISDICTION */}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] gap-2 mb-2">
              
              {/* Product Authorization */}
              <div className="bg-canvas px-3 py-2.5 rounded-xl border border-solid border-line">
                <div className="text-[13px] font-extrabold text-violet-600 dark:text-violet-400 mb-2 flex items-center gap-1.5">
                  <Package size={16} /> Authorized Product Machinery
                </div>
                <div className="mb-2">
                  <span className="text-muted text-[11.5px]">Product Category: </span>
                  <strong className="text-ink text-[13px]">
                    {view360Party.product_category || 'Implement & Spare Parts'}
                  </strong>
                </div>

                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {(() => {
                    const authList = (party360Data?.product_authorizations && party360Data.product_authorizations.length > 0)
                      ? party360Data.product_authorizations.map(a => a.product_name || a.order_category)
                      : (Array.isArray(view360Party.product_authorizations) && view360Party.product_authorizations.length > 0)
                      ? view360Party.product_authorizations.map(a => a.product_name || a)
                      : ['ROTAVATOR', 'SPARE_PARTS'];

                    return authList.map((pName, i) => (
                      <span
                        key={i}
                        className="text-[11.5px] font-bold py-0.5 px-2.5 bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-solid border-violet-500/25 rounded-md"
                      >
                        ⚙️ {pName}
                      </span>
                    ));
                  })()}
                </div>
              </div>

              {/* Territory Allocation & Area Jurisdiction */}
              <div className="bg-canvas px-3 py-2.5 rounded-xl border border-solid border-line">
                <div className="text-[13px] font-extrabold text-accent mb-2 flex items-center gap-1.5">
                  <MapPin size={16} /> Territory Jurisdiction &amp; Area Coverage
                </div>
                <div className="text-[13px] flex flex-col gap-2">
                  <div>
                    <span className="text-muted text-[11.5px]">Jurisdiction Zone: </span>
                    <strong className="text-ink">{view360Party.zone || 'North Zone'}</strong>
                  </div>

                  {/* Assigned districts chips for distributors */}
                  {(() => {
                    const rawDists = view360Party.assigned_districts || view360Party.headquarter_districts;
                    const distList = Array.isArray(rawDists)
                      ? rawDists
                      : (typeof rawDists === 'string' && rawDists ? rawDists.split(',').map(s => s.trim()).filter(Boolean) : []);

                    if (distList.length > 0) {
                      return (
                        <div>
                          <span className="text-muted text-[11.5px] block mb-1">
                            Assigned Headquarter Districts:
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {distList.map((d, i) => (
                              <span key={i} className="text-[11.5px] bg-blue-500/15 text-blue-700 dark:text-blue-300 py-0.5 px-2 rounded border border-solid border-blue-500/25">
                                📍 {d}
                              </span>
                            ))}
                          </div>
                        </div>
                      );
                    }
                    return null;
                  })()}

                  {/* Market Coverage Area for Dealers */}
                  {view360Party.party_type === 'Dealer' && (
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,170px),1fr))] gap-2 mt-0.5">
                      <div>
                        <span className="text-muted text-[11.5px]">Showroom Area</span>
                        <strong className="text-ink block tabular-nums">{view360Party.showroom_area_sqft || 2500} sq.ft.</strong>
                      </div>
                      <div>
                        <span className="text-muted text-[11.5px]">Dealership Type</span>
                        <strong className="text-emerald-600 dark:text-emerald-400 block">{view360Party.dealership_type || 'EXCLUSIVE_SWAN'}</strong>
                      </div>
                    </div>
                  )}
                </div>
              </div>

            </div>

            {/* 7. DEDICATED SWAN SALES & SERVICE TEAM (ALL 8 ROLES) */}
            <div className="bg-canvas px-3 py-2.5 rounded-xl border border-solid border-line">
              <div className="text-[13.5px] font-extrabold text-indigo-600 dark:text-indigo-400 mb-2 flex items-center gap-1.5">
                <Users size={16} /> Dedicated Swan Company Personnel (8 Assigned Roles)
              </div>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-2">
                {ALL_CLIENT_TEAM_ROLES.map(role => {
                  // Find assigned employee names for this role
                  const assigned = (party360Data?.team_assignments || view360Party.team_assignments || [])
                    .filter(a => a.role_in_party === role.id)
                    .map(a => a.employee_name);

                  return (
                    <div key={role.id} className="bg-surface p-2.5 rounded-lg border border-solid border-line">
                      <span className="text-muted text-[11.5px] block font-semibold">
                        {role.id}
                      </span>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {assigned.length > 0 ? (
                          assigned.map((name, i) => (
                            <span key={i} className="inline-block text-[12px] text-ink font-bold">
                              {name}
                            </span>
                          ))
                        ) : (
                          <span className="text-[11.5px] text-muted italic">Unassigned</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* CONFIRMATION POPUP FOR PERMANENT PARTY DELETION */}
      {/* ========================================================= */}
      {deleteConfirmParty && (
        <div
          className="crm-saas-modal-backdrop z-[99999] p-2"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isDeletingParty) {
              setDeleteConfirmParty(null);
            }
          }}
        >
          <div className="crm-saas-modal border-[1.5px] border-solid border-red-500/45 rounded-[20px] py-5 px-4 w-full max-w-[480px] text-ink text-center shadow-[0_25px_55px_rgba(0,0,0,0.45),0_0_30px_rgba(239,68,68,0.18)] relative">
            {/* Top Close [x] */}
            <button
              type="button"
              disabled={isDeletingParty}
              onClick={() => setDeleteConfirmParty(null)}
              className={`absolute top-4 right-4 bg-raised hover:bg-red-500/15 border-0 text-muted hover:text-ink rounded-full w-8 h-8 flex items-center justify-center transition-colors ${
                isDeletingParty ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
              }`}
            >
              <X size={16} />
            </button>

            {/* Glowing Icon Badge */}
            <div className="w-[72px] h-[72px] rounded-full mx-auto mb-5 bg-gradient-to-br from-red-500/20 to-red-700/10 border-2 border-solid border-red-500 flex items-center justify-center shadow-[0_0_24px_rgba(239,68,68,0.3)] text-red-500">
              <Trash2 size={34} />
            </div>

            {/* Badge */}
            <div className="mb-1.5">
              <span className="text-[11.5px] font-extrabold uppercase tracking-wider py-0.5 px-2.5 rounded-md bg-red-500/15 text-red-600 dark:text-red-400 border border-solid border-red-500/30">
                Delete Channel Partner
              </span>
            </div>

            {/* Title */}
            <h3 className="text-xl font-extrabold text-ink my-2 mx-0">
              Delete &ldquo;{deleteConfirmParty.firm_name}&rdquo;?
            </h3>

            {/* Partner Details Card */}
            <div className="bg-canvas border border-solid border-line rounded-[10px] py-3 px-4 mt-3.5 mb-5 text-[13px] text-left">
              <div className="flex justify-between mb-1">
                <span className="text-muted">Partner Code:</span>
                <strong className="text-sky-600 dark:text-sky-400 font-mono tabular-nums">{deleteConfirmParty.party_universal_code || 'Pending'}</strong>
              </div>
              <div className="flex justify-between mb-1">
                <span className="text-muted">Partner Tier:</span>
                <strong className="text-amber-600 dark:text-amber-400">{deleteConfirmParty.party_type || 'Partner'}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Location:</span>
                <strong className="text-ink">
                  {[deleteConfirmParty.district_name, deleteConfirmParty.state_name].filter(Boolean).join(', ') || '-'}
                </strong>
              </div>
            </div>

            <p className="mt-0 mb-6 mx-0 text-[13px] text-muted leading-relaxed">
              ⚠️ This will permanently remove this partner and all related contacts, addresses, commercial terms, product authorizations, and stage configurations.
              {deleteConfirmParty.source_lead_id ? ' The associated lead will be safely reset so you can re-transfer it.' : ''}
            </p>

            {/* Action Buttons */}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={isDeletingParty}
                onClick={() => setDeleteConfirmParty(null)}
                className={`crm-saas-btn-secondary flex-1 py-3 px-4 bg-raised border border-solid border-line-strong rounded-lg text-ink font-bold text-[14px] transition-colors ${
                  isDeletingParty ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                }`}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingParty}
                onClick={() => executeDeleteParty(deleteConfirmParty)}
                className={`flex-[1.25] py-3 px-4 bg-gradient-to-br from-red-500 to-red-600 hover:from-red-600 hover:to-red-700 border-0 rounded-lg text-white font-extrabold text-[14px] flex items-center justify-center gap-1.5 shadow-[0_4px_14px_rgba(239,68,68,0.35)] transition-colors ${
                  isDeletingParty ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
                }`}
              >
                {isDeletingParty ? (
                  <>
                    <RefreshCw size={15} className="animate-spin" />
                    Deleting...
                  </>
                ) : (
                  <>
                    <Trash2 size={15} />
                    Yes, Delete Party
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* CENTERED SUCCESS & ALERT POPUP MODAL (REPLACES BROWSER ALERT) */}
      {/* ========================================================= */}
      {centerAlert.isOpen && (
        <div
          className="crm-saas-modal-backdrop z-[99999] p-2"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              if (centerAlert.onConfirm) centerAlert.onConfirm();
              setCenterAlert(prev => ({ ...prev, isOpen: false }));
            }
          }}
        >
          <div
            className={`crm-saas-modal border-[1.5px] border-solid rounded-[20px] py-5 px-4 w-full max-w-[460px] text-ink text-center relative ${
              centerAlert.type === 'success'
                ? 'border-emerald-500/45 shadow-[0_25px_55px_rgba(0,0,0,0.45),0_0_30px_rgba(16,185,129,0.2)]'
                : centerAlert.type === 'error'
                ? 'border-red-500/45 shadow-[0_25px_55px_rgba(0,0,0,0.45),0_0_30px_rgba(239,68,68,0.2)]'
                : 'border-amber-500/45 shadow-[0_25px_55px_rgba(0,0,0,0.45),0_0_30px_rgba(245,158,11,0.2)]'
            }`}
          >
            {/* Top Close [x] */}
            <button
              type="button"
              onClick={() => {
                if (centerAlert.onConfirm) centerAlert.onConfirm();
                setCenterAlert(prev => ({ ...prev, isOpen: false }));
              }}
              className="absolute top-4 right-4 bg-raised hover:bg-line/60 border-0 text-muted hover:text-ink cursor-pointer rounded-full w-8 h-8 flex items-center justify-center transition-colors"
            >
              <X size={16} />
            </button>

            {/* Glowing Icon Badge */}
            <div
              className={`w-[74px] h-[74px] rounded-full mx-auto mb-5 border-2 border-solid flex items-center justify-center ${
                centerAlert.type === 'success'
                  ? 'bg-gradient-to-br from-emerald-500/20 to-emerald-600/10 border-emerald-500 shadow-[0_0_20px_rgba(16,185,129,0.3)]'
                  : centerAlert.type === 'error'
                  ? 'bg-gradient-to-br from-red-500/20 to-red-700/10 border-red-500 shadow-[0_0_20px_rgba(239,68,68,0.3)]'
                  : 'bg-gradient-to-br from-amber-500/20 to-amber-700/10 border-amber-500 shadow-[0_0_20px_rgba(245,158,11,0.3)]'
              }`}
            >
              {centerAlert.type === 'success' ? (
                <span className="text-[36px] leading-none">🎉</span>
              ) : centerAlert.type === 'error' ? (
                <span className="text-[36px] leading-none">⚠️</span>
              ) : (
                <span className="text-[36px] leading-none">ℹ️</span>
              )}
            </div>

            {/* Title / Badge */}
            <div className="mb-1.5">
              <span
                className={`text-[11.5px] font-extrabold uppercase tracking-wider py-0.5 px-2.5 rounded-md border border-solid ${
                  centerAlert.type === 'success'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : centerAlert.type === 'error'
                    ? 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30'
                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                }`}
              >
                {centerAlert.title || 'Notification'}
              </span>
            </div>

            {/* Main Message requested by user */}
            <h3 className="text-xl font-extrabold text-ink mt-2.5 mb-2 mx-0 leading-snug">
              {centerAlert.message}
            </h3>

            {/* SubMessage if present */}
            {centerAlert.subMessage && (
              <p className="mt-0 mb-4 mx-0 text-[13.5px] text-muted leading-snug">
                {centerAlert.subMessage}
              </p>
            )}

            {/* Partner Info Details if available */}
            {centerAlert.partnerName && (
              <div className="bg-canvas border border-solid border-line rounded-[10px] py-3 px-4 mt-4 mb-6 text-[13.5px]">
                <div className="font-bold text-ink text-[14.5px]">
                  {centerAlert.partnerName}
                </div>
                <div className="text-muted text-[12.5px] mt-1 flex items-center justify-center gap-2 flex-wrap tabular-nums">
                  {centerAlert.partnerCode && <span>Code: <strong className="font-mono text-ink">{centerAlert.partnerCode}</strong></span>}
                  <span>•</span>
                  <span>Operational Status: <strong className="text-emerald-600 dark:text-emerald-400">{centerAlert.status || 'Active'}</strong></span>
                </div>
              </div>
            )}

            {!centerAlert.partnerName && !centerAlert.subMessage && <div className="h-5" />}

            {/* Action Button */}
            <button
              type="button"
              onClick={() => {
                if (centerAlert.onConfirm) centerAlert.onConfirm();
                setCenterAlert(prev => ({ ...prev, isOpen: false }));
              }}
              className={`w-full py-3.5 px-6 border-0 rounded-[10px] text-white font-extrabold text-[15px] cursor-pointer flex items-center justify-center gap-2 transition-colors ${
                centerAlert.type === 'success'
                  ? 'bg-gradient-to-br from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700 shadow-[0_4px_18px_rgba(16,185,129,0.35)]'
                  : centerAlert.type === 'error'
                  ? 'bg-gradient-to-br from-red-500 to-red-600 hover:from-red-600 hover:to-red-700 shadow-[0_4px_18px_rgba(239,68,68,0.35)]'
                  : 'bg-gradient-to-br from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 shadow-[0_4px_18px_rgba(245,158,11,0.35)]'
              }`}
            >
              <CheckCircle2 size={18} />
              {centerAlert.confirmText || 'OK'}
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
