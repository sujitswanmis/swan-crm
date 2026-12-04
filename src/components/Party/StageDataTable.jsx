'use client';

import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import React, { useState, useMemo, useEffect } from 'react';
import {
  Search, Filter, CheckCircle2, Clock, AlertCircle, ArrowRight,
  Building2, ShieldCheck, Check, Plus, ExternalLink, RefreshCw,
  Users, MapPin, Phone, Shield, ChevronRight, Trash2, Eye,
  Upload, Download, FileText, AlertTriangle, ArrowRightLeft, UserPlus, X, RotateCcw
} from 'lucide-react';
import MaskedPhoneDisplay from '@/components/common/MaskedPhoneDisplay';
import PartyImportModal from './PartyImportModal';
import S07BulkTeamModal from './S07BulkTeamModal';
import { B2B_OPERATIONAL_STATUSES } from './StageConfigModal';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import { matchesCompanyToken, expandCompanyAliases } from '@/utils/branchAccess';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';

const STAGE_CONFIGS = {
  s01: {
    badge: 'STAGE S01',
    badgeColor: '#38bdf8',
    badgeBg: 'rgba(56,189,248,0.15)',
    title: 'S01 Party Master Creation — Channel Partner Pipeline',
    desc: 'Incoming and on-file channel partners. Verify legal firm identity, constitution, GSTIN, and primary contact channels.',
    filterTiers: null,
    isEligible: (app) => Boolean(app.s00),
    checkApproval: (app) => app.s01,
    col5Title: 'GSTIN & Source Origin'
  },
  s02: {
    badge: 'STAGE S02',
    badgeColor: '#60a5fa',
    badgeBg: 'rgba(96,165,250,0.15)',
    title: 'S02 Distributor Registration — Master Channel Hubs',
    desc: 'Level 1 Super Stockists and Master Regional Hubs. Allocate jurisdiction zones and logistics territories.',
    filterTiers: ['Distributor'],
    isEligible: (app) => Boolean(app.s01),
    checkApproval: (app) => app.s02,
    col5Title: 'Jurisdiction Zone & Route'
  },
  s03: {
    badge: 'STAGE S03',
    badgeColor: '#34d399',
    badgeBg: 'rgba(16,185,129,0.15)',
    title: 'S03 Dealer Registration — Authorized Showrooms',
    desc: 'Level 2 Authorized Showroom Dealerships. Mandatory mapping to an active Parent Distributor.',
    filterTiers: ['Dealer'],
    isEligible: (app) => Boolean(app.s01),
    checkApproval: (app) => app.s03,
    col5Title: 'Parent Distributor & Showroom'
  },
  s04: {
    badge: 'STAGE S04',
    badgeColor: '#fbbf24',
    badgeBg: 'rgba(245,158,11,0.15)',
    title: 'S04 Sub-Dealer Registration — Retail Counters',
    desc: 'Level 3 Retail Counters. Mandatory mapping to an active Parent Dealer and auto-linked Distributor.',
    filterTiers: ['Sub-Dealer'],
    isEligible: (app) => Boolean(app.s01),
    checkApproval: (app) => app.s04,
    col5Title: 'Parent Dealer & Derived Distributor'
  },
  s05: {
    badge: 'STAGE S05',
    badgeColor: '#f59e0b',
    badgeBg: 'rgba(245,158,11,0.15)',
    title: 'S05 Commercial Security Details & Billing Route Pipeline',
    desc: 'Configure Direct Company Billing vs Distributor Billed, Security Deposit Amount, and Security Cheque/PDC.',
    filterTiers: null,
    isEligible: (app) => Boolean(app.tier),
    checkApproval: (app) => app.s05,
    col5Title: 'Billing Route & Security Terms'
  },
  s06: {
    badge: 'STAGE S06',
    badgeColor: '#38bdf8',
    badgeBg: 'rgba(56,189,248,0.15)',
    title: 'S06 Product Authorization & Territory Allocation Pipeline',
    desc: 'Authorize implement machinery categories (Rotavator, Mulcher, etc.) and assign geographic districts.',
    filterTiers: null,
    isEligible: (app) => Boolean(app.s05),
    checkApproval: (app) => app.s06,
    col5Title: 'Category, Products & Territory'
  },
  s07: {
    badge: 'STAGE S07',
    badgeColor: '#a78bfa',
    badgeBg: 'rgba(167,139,250,0.15)',
    title: 'S07 Sales & Service Team Assignment Pipeline (8 Dedicated Roles)',
    desc: 'Assign dedicated company personnel across 8 roles (NSM, RSM, ASM, Sales Executive, Telecaller, Sales Coordinator, CRM, Service Person).',
    filterTiers: null,
    isEligible: (app) => Boolean(app.s06),
    checkApproval: (app) => app.s07,
    col5Title: 'Assigned Sales & Service Personnel'
  },
  s08: {
    badge: 'STAGE S08',
    badgeColor: '#10b981',
    badgeBg: 'rgba(16,185,129,0.15)',
    title: 'S08 Partner Activation & Operational Status Desk',
    desc: 'Validate 5-gate pre-flight readiness checklist and assign live operational status (Active, Hold, Payment Issues).',
    filterTiers: null,
    isEligible: (app) => Boolean(app.s07),
    checkApproval: (app) => app.s08,
    col5Title: 'Pre-Flight Readiness & Status'
  }
};

export default function StageDataTable({
  stageId,
  parties = [],
  activePartyId = null,
  onSelectParty,
  getStageApprovalStatus,
  onNewParty,
  onDeleteParty,
  refreshData,
  tenantId = null,
  userName = '',
  employees = [],
  canBulkManageS07 = false,
  searchTerm: controlledSearchTerm,
  onSearchChange,
  stateFilter: controlledStateFilter,
  onStateChange,
  districtFilter: controlledDistrictFilter,
  onDistrictChange,
  tierFilter: controlledTierFilter,
  onTierChange,
  availableStates: providedStates,
  availableDistricts: providedDistricts,
  availableTiers: providedTiers,
  companyFilter: controlledCompanyFilter,
  onCompanyChange,
  branches: providedBranches
}) {
  const meta = STAGE_CONFIGS[stageId] || STAGE_CONFIGS.s01;
  const isS07 = stageId === 's07';
  const isS07BulkEnabled = isS07 && canBulkManageS07 === true;
  const [tableView, setTableView] = useTableViewPreference('Party/StageDataTable-1');
  const [showImportModal, setShowImportModal] = useState(false);
  const [showBulkS07Modal, setShowBulkS07Modal] = useState(false);
  const [bulkS07InitialTab, setBulkS07InitialTab] = useState('ASSIGN');
  const [selectedS07Ids, setSelectedS07Ids] = useState([]);
  const [s07EmployeeFilter, setS07EmployeeFilter] = useState('ALL');
  const [bulkBanner, setBulkBanner] = useState(null);
  const [localSearchTerm, setLocalSearchTerm] = useState('');
  const [localStateFilter, setLocalStateFilter] = useState('ALL');
  const [localDistrictFilter, setLocalDistrictFilter] = useState('ALL');
  const [localTierFilter, setLocalTierFilter] = useState('ALL');
  const [localCompanyFilter, setLocalCompanyFilter] = useState('ALL');

  const searchTerm = controlledSearchTerm !== undefined ? controlledSearchTerm : localSearchTerm;
  const setSearchTerm = onSearchChange || setLocalSearchTerm;
  const stateFilter = controlledStateFilter !== undefined ? controlledStateFilter : localStateFilter;
  const setStateFilter = onStateChange || setLocalStateFilter;
  const districtFilter = controlledDistrictFilter !== undefined ? controlledDistrictFilter : localDistrictFilter;
  const setDistrictFilter = onDistrictChange || setLocalDistrictFilter;
  const tierFilter = controlledTierFilter !== undefined ? controlledTierFilter : localTierFilter;
  const setTierFilter = onTierChange || setLocalTierFilter;
  const companyFilter = controlledCompanyFilter !== undefined ? controlledCompanyFilter : localCompanyFilter;
  const setCompanyFilter = onCompanyChange || setLocalCompanyFilter;

  const [statusFilter, setStatusFilter] = useState('ALL'); // 'ALL' | 'PENDING' | 'APPROVED'
  const [localDynamicBranches, setLocalDynamicBranches] = useState([]);
  const dynamicBranches = Array.isArray(providedBranches) ? providedBranches : localDynamicBranches;

  useEffect(() => {
    if (Array.isArray(providedBranches)) return;
    let isMounted = true;
    getTenantBranches('New Swan Group')
      .then(res => {
        if (isMounted && res?.success && Array.isArray(res.branches)) {
          setLocalDynamicBranches(res.branches.filter(b => b.is_active !== false));
        }
      })
      .catch(() => {});
    return () => { isMounted = false; };
  }, [providedBranches]);
  const [onlyStageTier, setOnlyStageTier] = useState(Boolean(meta.filterTiers));

  // Sync stage-specific defaults when switching stages while StageDataTable stays mounted
  useEffect(() => {
    setOnlyStageTier(Boolean(meta.filterTiers));
    setSelectedS07Ids([]);
    setBulkBanner(null);
  }, [stageId, meta.filterTiers]);
  const [pageSize, setPageSize] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const settings = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (settings.defaultPageSize) {
          if (settings.defaultPageSize === 'All') return 100000;
          return parseInt(settings.defaultPageSize, 10) || 15;
        }
      } catch (e) {}
    }
    return 15;
  });
  const [currentPage, setCurrentPage] = useState(1);

  // Reset to first page when search or filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter, companyFilter, tierFilter, stateFilter, districtFilter, onlyStageTier, stageId]);

  const stateOptions = useMemo(() => {
    if (Array.isArray(providedStates)) return providedStates;
    return Array.from(new Set((parties || []).map(p => (p.state_name || '').trim()).filter(Boolean))).sort();
  }, [providedStates, parties]);

  const districtOptions = useMemo(() => {
    if (stateFilter === 'ALL') return [];
    if (Array.isArray(providedDistricts)) return providedDistricts;
    const targetState = stateFilter.trim().toLowerCase();
    return Array.from(new Set(
      (parties || [])
        .filter(p => (p.state_name || '').trim().toLowerCase() === targetState)
        .map(p => (p.district_name || '').trim())
        .filter(Boolean)
    )).sort();
  }, [stateFilter, providedDistricts, parties]);

  const tierOptions = useMemo(() => {
    if (Array.isArray(providedTiers) && providedTiers.length > 0) return providedTiers;
    const base = ['Distributor', 'Dealer', 'Sub-Dealer'];
    const extras = Array.from(new Set(
      (parties || [])
        .map(p => (p.party_type || '').trim())
        .filter(t => t && !base.includes(t))
    )).sort();
    return [...base, ...extras];
  }, [providedTiers, parties]);

  const handleStateSelectChange = (newState) => {
    setStateFilter(newState);
    setDistrictFilter('ALL');
    setCurrentPage(1);
  };

  const hasAnyActiveFilter = Boolean(
    searchTerm ||
    statusFilter !== 'ALL' ||
    companyFilter !== 'ALL' ||
    tierFilter !== 'ALL' ||
    stateFilter !== 'ALL' ||
    districtFilter !== 'ALL' ||
    (isS07 && s07EmployeeFilter !== 'ALL')
  );

  const handleClearAllFilters = () => {
    setSearchTerm('');
    setStatusFilter('ALL');
    setCompanyFilter('ALL');
    setTierFilter('ALL');
    setStateFilter('ALL');
    setDistrictFilter('ALL');
    setS07EmployeeFilter('ALL');
    setCurrentPage(1);
  };

  // Compute status map for all parties
  const partyApprovalMap = useMemo(() => {
    const map = new Map();
    if (!parties || !getStageApprovalStatus) return map;
    for (const p of parties) {
      map.set(p.id, getStageApprovalStatus(p));
    }
    return map;
  }, [parties, getStageApprovalStatus]);

  // Filter parties that are eligible for this stage (previous stage confirmed) and tier filter
  const tierFilteredParties = useMemo(() => {
    if (!parties) return [];
    return parties.filter(p => {
      const app = partyApprovalMap.get(p.id) || {};
      // 1. Stage eligibility: previous stage MUST be confirmed before party shows here
      if (meta.isEligible && !meta.isEligible(app)) {
        return false;
      }
      // 2. Tier filter if applicable
      if (meta.filterTiers && onlyStageTier) {
        return meta.filterTiers.includes(p.party_type);
      }
      return true;
    });
  }, [parties, partyApprovalMap, meta, onlyStageTier]);

  // Summary counts
  const { totalCount, pendingCount, approvedCount } = useMemo(() => {
    let pending = 0;
    let approved = 0;
    for (const p of tierFilteredParties) {
      const app = partyApprovalMap.get(p.id) || {};
      const isApp = meta.checkApproval(app);
      if (isApp) approved++;
      else pending++;
    }
    return {
      totalCount: tierFilteredParties.length,
      pendingCount: pending,
      approvedCount: approved
    };
  }, [tierFilteredParties, partyApprovalMap, meta]);

  // Assigned S07 employee options (computed for S07 filter only)
  const s07EmployeeOptions = useMemo(() => {
    if (!isS07) return [];
    const counts = new Map();
    for (const p of tierFilteredParties) {
      const seen = new Set();
      for (const a of p.team_assignments || []) {
        const name = String(a.employee_name || '').trim();
        if (!name) continue;
        const key = name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        if (!counts.has(key)) counts.set(key, { name, count: 0 });
        counts.get(key).count += 1;
      }
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [isS07, tierFilteredParties]);

  // Filter parties by search term and status
  const displayedParties = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();

    return tierFilteredParties.filter(p => {
      const app = partyApprovalMap.get(p.id) || {};
      const isApproved = meta.checkApproval(app);

      // Status Filter
      if (statusFilter === 'PENDING' && isApproved) return false;
      if (statusFilter === 'APPROVED' && !isApproved) return false;

      // Company Filter
      if (companyFilter !== 'ALL') {
        const rawCodeBranch = (p.party_universal_code || '').split('-')[1];
        const partyComp = p.our_company || rawCodeBranch || 'NSMLR';
        if (!matchesCompanyToken(partyComp, expandCompanyAliases(companyFilter))) return false;
      }

      // Channel Tier Filter
      if (tierFilter !== 'ALL' && (p.party_type || '').trim().toLowerCase() !== tierFilter.trim().toLowerCase()) {
        return false;
      }

      // State Filter
      if (stateFilter !== 'ALL' && (p.state_name || '').trim().toLowerCase() !== stateFilter.trim().toLowerCase()) {
        return false;
      }

      // State-Dependent District Filter
      if (stateFilter !== 'ALL' && districtFilter !== 'ALL' && (p.district_name || '').trim().toLowerCase() !== districtFilter.trim().toLowerCase()) {
        return false;
      }

      // S07 Assigned Employee Filter
      if (isS07 && s07EmployeeFilter !== 'ALL') {
        const assigns = p.team_assignments || [];
        if (s07EmployeeFilter === 'UNASSIGNED') {
          if (assigns.length > 0) return false;
        } else {
          const targetLower = s07EmployeeFilter.toLowerCase();
          if (!assigns.some(a => String(a.employee_name || '').trim().toLowerCase() === targetLower)) {
            return false;
          }
        }
      }

      // Search Term Filter
      if (!term) return true;

      const code = (p.party_universal_code || '').toLowerCase();
      const company = (p.our_company || '').toLowerCase();
      const firm = (p.firm_name || '').toLowerCase();
      const legal = (p.legal_name || '').toLowerCase();
      const phone = [
        p.primary_mobile, p.biz_contact_no_1, p.biz_contact_no_2,
        p.contact_mobile_1_1, p.contact_mobile_2_1, p.contact_mobile_3_1
      ].filter(Boolean).join(' ').toLowerCase();
      const contactPerson = [
        p.contact_person_name_1, p.contact_person_name_2, p.contact_person_name_3,
        p.owner_name, p.contact_person
      ].filter(Boolean).join(' ').toLowerCase();
      const district = (p.district_name || '').toLowerCase();
      const state = (p.state_name || '').toLowerCase();
      const gstin = (p.gstin || '').toLowerCase();
      const teamText = isS07
        ? (p.team_assignments || []).map(a => `${a.role_in_party || ''} ${a.employee_name || ''}`).join(' ').toLowerCase()
        : '';

      return (
        code.includes(term) ||
        company.includes(term) ||
        firm.includes(term) ||
        legal.includes(term) ||
        phone.includes(term) ||
        contactPerson.includes(term) ||
        district.includes(term) ||
        state.includes(term) ||
        gstin.includes(term) ||
        (teamText && teamText.includes(term))
      );
    });
  }, [tierFilteredParties, partyApprovalMap, meta, statusFilter, companyFilter, tierFilter, stateFilter, districtFilter, searchTerm, isS07, s07EmployeeFilter]);

  // Pagination calculations
  const totalRecords = displayedParties.length;
  const effectivePageSize = (pageSize === 'All' || pageSize === 100000) ? (totalRecords || 1) : Number(pageSize);
  const totalPages = effectivePageSize > 0 ? Math.ceil(totalRecords / effectivePageSize) : 1;
  const validCurrentPage = Math.min(Math.max(1, currentPage), Math.max(1, totalPages));

  const paginatedParties = useMemo(() => {
    if (pageSize === 'All' || pageSize === 100000) return displayedParties;
    const start = (validCurrentPage - 1) * effectivePageSize;
    return displayedParties.slice(start, start + effectivePageSize);
  }, [displayedParties, validCurrentPage, effectivePageSize, pageSize]);

  // S07 Bulk selection helpers
  const selectedS07IdSet = useMemo(() => new Set(selectedS07Ids), [selectedS07Ids]);
  const selectedS07Parties = useMemo(
    () => (isS07BulkEnabled ? displayedParties.filter(p => selectedS07IdSet.has(p.id)) : []),
    [isS07BulkEnabled, displayedParties, selectedS07IdSet]
  );
  const isAllS07PageSelected = useMemo(() => {
    if (!isS07BulkEnabled || paginatedParties.length === 0) return false;
    return paginatedParties.every(p => selectedS07IdSet.has(p.id));
  }, [isS07BulkEnabled, paginatedParties, selectedS07IdSet]);

  const handleToggleS07PageAll = () => {
    if (!isS07BulkEnabled) return;
    const pageIds = paginatedParties.map(p => p.id);
    if (isAllS07PageSelected) {
      const pageSet = new Set(pageIds);
      setSelectedS07Ids(prev => prev.filter(id => !pageSet.has(id)));
    } else {
      setSelectedS07Ids(prev => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const handleToggleS07Row = (partyId) => {
    if (!isS07BulkEnabled) return;
    setSelectedS07Ids(prev => (prev.includes(partyId) ? prev.filter(id => id !== partyId) : [...prev, partyId]));
  };

  const openS07BulkModal = (tab = 'ASSIGN') => {
    setBulkS07InitialTab(tab);
    setShowBulkS07Modal(true);
  };

  // Export Current Stage Filtered Parties to CSV
  const handleExportStageCSV = () => {
    if (!displayedParties || displayedParties.length === 0) {
      alert(`No records available to export for ${meta.badge || 'this stage'}.`);
      return;
    }

    const isS01 = stageId === 's01';
    const headers = isS01 ? [
      'firm_name',
      'legal_name',
      'party_type',
      'our_company',
      'constitution_type',
      'gstin',
      'pan',
      'state_name',
      'district_name',
      'location_name',
      'tehsil',
      'block_name',
      'pincode',
      'address',
      'biz_contact_no_1',
      'biz_contact_no_2',
      'biz_alt_no_1',
      'biz_alt_no_2',
      'biz_email_1',
      'biz_email_2',
      'biz_alt_email_1',
      'biz_alt_email_2',
      'contact_person_name_1',
      'contact_mobile_1_1',
      'contact_mobile_1_2',
      'contact_alt_mobile_1_1',
      'contact_alt_mobile_1_2',
      'contact_email_1_2',
      'contact_alt_email_1_1',
      'contact_person_name_2',
      'contact_mobile_2_1',
      'contact_mobile_2_2',
      'contact_alt_mobile_2_1',
      'contact_alt_mobile_2_2',
      'contact_email_2_2',
      'contact_alt_email_2_1',
      'contact_person_name_3',
      'contact_mobile_3_1',
      'contact_mobile_3_2',
      'contact_alt_mobile_3_1',
      'contact_alt_mobile_3_2',
      'contact_email_3_1',
      'contact_email_3_2',
      'contact_alt_email_3_1'
    ] : [
      'S.No',
      'Party Universal Code',
      'Channel Code',
      'Firm Name',
      'Legal Name',
      'Party Tier',
      'Operating Company',
      'Contact Person',
      'Primary Mobile',
      'Alt Mobile',
      'Email',
      'State',
      'District',
      'Tehsil',
      'Pincode',
      'Address',
      'GSTIN',
      'PAN',
      'Billing Route',
      'Approval Status',
      'Created Date (IST)'
    ];

    const rows = displayedParties.map((p, idx) => {
      const app = partyApprovalMap.get(p.id) || {};
      const isApproved = meta.checkApproval(app);
      const createdDateIST = p.created_at ? new Date(p.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '-';
      const chCode = p.distributor_code || p.dealer_code || p.sub_dealer_code || p.party_universal_code || '';
      const mobile = p.contact_mobile_1_1 || p.primary_mobile || p.biz_contact_no_1 || '';
      const altMob = p.biz_contact_no_2 || p.contact_mobile_1_2 || '';
      const contactPerson = p.contact_person_name_1 || p.owner_name || '';

      if (isS01) {
        const m = p.meta || {};
        return [
          `"${(p.firm_name || '').replace(/"/g, '""')}"`,
          `"${(p.legal_name || '').replace(/"/g, '""')}"`,
          `"${p.party_type || 'Dealer'}"`,
          `"${(p.our_company === 'NSTL' || p.our_company === 'NSTLP') ? 'NSTLP' : (p.our_company || m.our_company || 'NSMLR')}"`,
          `"${p.constitution_type || m.constitution_type || 'PROPRIETORSHIP'}"`,
          `"${p.gstin || ''}"`,
          `"${p.pan || ''}"`,
          `"${p.state_name || m.state_name || 'Punjab'}"`,
          `"${p.district_name || m.district_name || ''}"`,
          `"${p.city_village || m.city_village || ''}"`,
          `"${p.tehsil || m.tehsil || ''}"`,
          `"${p.block_name || m.block_name || ''}"`,
          `"${p.pincode || m.pincode || ''}"`,
          `"${(p.address || m.address || '').replace(/"/g, '""')}"`,
          `"${p.biz_contact_no_1 || m.biz_contact_no_1 || p.primary_mobile || ''}"`,
          `"${p.biz_contact_no_2 || m.biz_contact_no_2 || ''}"`,
          `"${p.biz_alt_no_1 || m.biz_alt_no_1 || ''}"`,
          `"${p.biz_alt_no_2 || m.biz_alt_no_2 || ''}"`,
          `"${p.biz_email_1 || m.biz_email_1 || p.official_email || ''}"`,
          `"${p.biz_email_2 || m.biz_email_2 || ''}"`,
          `"${p.biz_alt_email_1 || m.biz_alt_email_1 || ''}"`,
          `"${p.biz_alt_email_2 || m.biz_alt_email_2 || ''}"`,
          `"${(p.contact_person_name_1 || m.contact_person_name_1 || p.owner_name || '').replace(/"/g, '""')}"`,
          `"${p.contact_mobile_1_1 || m.contact_mobile_1_1 || p.primary_mobile || ''}"`,
          `"${p.contact_mobile_1_2 || m.contact_mobile_1_2 || ''}"`,
          `"${p.contact_alt_mobile_1_1 || m.contact_alt_mobile_1_1 || ''}"`,
          `"${p.contact_alt_mobile_1_2 || m.contact_alt_mobile_1_2 || ''}"`,
          `"${p.contact_email_1_2 || m.contact_email_1_2 || ''}"`,
          `"${p.contact_alt_email_1_1 || m.contact_alt_email_1_1 || ''}"`,
          `"${(p.contact_person_name_2 || m.contact_person_name_2 || '').replace(/"/g, '""')}"`,
          `"${p.contact_mobile_2_1 || m.contact_mobile_2_1 || ''}"`,
          `"${p.contact_mobile_2_2 || m.contact_mobile_2_2 || ''}"`,
          `"${p.contact_alt_mobile_2_1 || m.contact_alt_mobile_2_1 || ''}"`,
          `"${p.contact_alt_mobile_2_2 || m.contact_alt_mobile_2_2 || ''}"`,
          `"${p.contact_email_2_2 || m.contact_email_2_2 || ''}"`,
          `"${p.contact_alt_email_2_1 || m.contact_alt_email_2_1 || ''}"`,
          `"${(p.contact_person_name_3 || m.contact_person_name_3 || '').replace(/"/g, '""')}"`,
          `"${p.contact_mobile_3_1 || m.contact_mobile_3_1 || ''}"`,
          `"${p.contact_mobile_3_2 || m.contact_mobile_3_2 || ''}"`,
          `"${p.contact_alt_mobile_3_1 || m.contact_alt_mobile_3_1 || ''}"`,
          `"${p.contact_alt_mobile_3_2 || m.contact_alt_mobile_3_2 || ''}"`,
          `"${p.contact_email_3_1 || m.contact_email_3_1 || ''}"`,
          `"${p.contact_email_3_2 || m.contact_email_3_2 || ''}"`,
          `"${p.contact_alt_email_3_1 || m.contact_alt_email_3_1 || ''}"`
        ].join(',');
      }

      return [
        `"${idx + 1}"`,
        `"${p.party_universal_code || ''}"`,
        `"${chCode}"`,
        `"${(p.firm_name || '').replace(/"/g, '""')}"`,
        `"${(p.legal_name || '').replace(/"/g, '""')}"`,
        `"${p.party_type || 'Dealer'}"`,
        `"${(p.our_company === 'NSTL' || p.our_company === 'NSTLP') ? 'NSTLP' : (p.our_company || 'NSMLR')}"`,
        `"${contactPerson.replace(/"/g, '""')}"`,
        `"${mobile}"`,
        `"${altMob}"`,
        `"${p.biz_email_1 || p.official_email || ''}"`,
        `"${p.state_name || 'Punjab'}"`,
        `"${p.district_name || ''}"`,
        `"${p.tehsil || ''}"`,
        `"${p.pincode || ''}"`,
        `"${(p.address || '').replace(/"/g, '""')}"`,
        `"${p.gstin || ''}"`,
        `"${p.pan || ''}"`,
        `"${p.billing_route_type || 'DIRECT_COMPANY_BILLING'}"`,
        `"${isApproved ? 'Approved' : 'Pending'}"`,
        `"${createdDateIST}"`
      ].join(',');
    });

    const csvData = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csvData], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    link.href = url;
    link.setAttribute('download', `Swan_Party_Master_${stageId.toUpperCase()}_${today}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Stage-specific column 5 content renderer
  const renderStageCol5 = (party, approvals) => {
    if (stageId === 's01') {
      return (
        <div>
          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
            GSTIN: <span style={{ color: party.gstin ? '#60a5fa' : '#94a3b8' }}>{party.gstin || 'Not Provided'}</span>
          </div>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
            {party.source_lead_id ? (
              <span style={{ color: '#38bdf8', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                <ExternalLink size={11} /> Lead Transferred (S00)
              </span>
            ) : (
              <span style={{ color: '#94a3b8' }}>Direct Onboarding</span>
            )}
            {party.constitution_type && ` • ${party.constitution_type}`}
          </div>
        </div>
      );
    }

    if (stageId === 's02') {
      const assignedDistricts = Array.isArray(party.assigned_districts) && party.assigned_districts.length > 0
        ? party.assigned_districts
        : (typeof party.assigned_districts === 'string' && party.assigned_districts
            ? party.assigned_districts.split(',').map(s => s.trim()).filter(Boolean)
            : (party.district_name ? party.district_name.split(',').map(s => s.trim()).filter(Boolean) : []));

      return (
        <div>
          <div style={{ fontWeight: 700, color: party.zone ? '#60a5fa' : '#fbbf24' }}>
            {party.zone || '⚠️ Zone Unassigned'}
          </div>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
            {party.billing_route_type === 'DIRECT_COMPANY_BILLING'
              ? '🏢 Direct Company'
              : party.billing_route_type === 'DEALER_BILLED'
              ? '🏬 Dealer Billed'
              : '👑 Distributor Billed'}
          </div>
          {assignedDistricts.length > 0 && (
            <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap', marginTop: '0.3rem' }}>
              {assignedDistricts.slice(0, 3).map((d, i) => (
                <span key={i} style={{ fontSize: '0.68rem', padding: '0.1rem 0.35rem', borderRadius: '4px', background: 'rgba(56,189,248,0.15)', color: '#38bdf8', fontWeight: 600 }}>
                  📍 {d}
                </span>
              ))}
              {assignedDistricts.length > 3 && (
                <span style={{ fontSize: '0.68rem', color: '#94a3b8', fontWeight: 600 }}>
                  +{assignedDistricts.length - 3} more
                </span>
              )}
            </div>
          )}
        </div>
      );
    }

    if (stageId === 's03') {
      return (
        <div>
          <div style={{ fontWeight: 600, color: party.parent_distributor_id ? '#34d399' : '#fbbf24' }}>
            👑 {party.parent_distributor_name || (party.parent_distributor_id ? 'Assigned Distributor' : '⚠️ Parent Pending')}
          </div>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
            {party.showroom_area_sqft ? `${party.showroom_area_sqft} sqft` : '2,500 sqft'} • {party.dealership_type || 'EXCLUSIVE'}
          </div>
        </div>
      );
    }

    if (stageId === 's04') {
      return (
        <div>
          <div style={{ fontWeight: 600, color: party.parent_dealer_id ? '#38bdf8' : '#fbbf24' }}>
            🏬 {party.parent_dealer_name || (party.parent_dealer_id ? 'Assigned Dealer' : '⚠️ Parent Pending')}
          </div>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
            Distributor: {party.parent_distributor_name || 'Auto-Linked'}
          </div>
        </div>
      );
    }

    if (stageId === 's05') {
      const depositAmt = party.security_deposit_amount || party.party_commercial_terms?.[0]?.security_deposit_amount;
      const billingLabel = party.billing_route_type === 'DIRECT_COMPANY_BILLING'
        ? '🏢 Direct Company'
        : party.billing_route_type === 'DEALER_BILLED'
        ? '🏬 Dealer Billed'
        : '👑 Distributor Billed';
      const billingColor = party.billing_route_type === 'DIRECT_COMPANY_BILLING'
        ? '#34d399'
        : party.billing_route_type === 'DEALER_BILLED'
        ? '#f59e0b'
        : '#60a5fa';

      return (
        <div>
          <div style={{ fontWeight: 700, color: billingColor }}>
            {billingLabel}
          </div>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
            Deposit: {depositAmt ? `₹${Number(depositAmt).toLocaleString('en-IN')}` : '₹0 / Nil'}
            {party.commercial_status === 'Completed' && ' • Verified'}
          </div>
          {party.billing_first_amount ? (
            <div style={{ fontSize: '0.71rem', color: '#94a3b8', marginTop: '0.2rem' }}>
              1st Bill: <strong style={{ color: '#38bdf8' }}>₹{Number(party.billing_first_amount).toLocaleString('en-IN')}</strong>
              {party.billing_first_status ? ` (${party.billing_first_status})` : ''}
              {party.billing_first_date ? ` • ${party.billing_first_date}` : ''}
            </div>
          ) : null}
        </div>
      );
    }

    if (stageId === 's06') {
      const authCount = party.product_authorizations?.length || 0;
      const cat = party.product_category || party.product_authorizations?.[0]?.product_category || (authCount > 1 ? 'Both' : (authCount === 1 ? (party.product_authorizations[0]?.product_name === 'SPARE_PARTS' ? 'Spare Part' : 'Implement') : null));
      const dist = party.district_name || 'All Mandis';
      const st = party.state_name || '';
      return (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
            {cat && (
              <span style={{
                fontSize: '0.72rem',
                fontWeight: 800,
                padding: '0.15rem 0.45rem',
                borderRadius: '4px',
                background: cat === 'Implement' ? 'rgba(56,189,248,0.2)' : (cat === 'Spare Part' ? 'rgba(245,158,11,0.2)' : 'rgba(16,185,129,0.2)'),
                color: cat === 'Implement' ? '#38bdf8' : (cat === 'Spare Part' ? '#fbbf24' : '#34d399'),
                border: `1px solid ${cat === 'Implement' ? '#0284c7' : (cat === 'Spare Part' ? '#d97706' : '#059669')}`
              }}>
                {cat}
              </span>
            )}
            <span style={{ fontWeight: 700, color: authCount > 0 ? '#38bdf8' : '#fbbf24' }}>
              {authCount > 0 ? `📦 ${authCount} Products Auth.` : '⚠️ Products Pending'}
            </span>
          </div>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
            Territory: {dist}{st ? `, ${st}` : ''}
          </div>
        </div>
      );
    }

    if (stageId === 's07') {
      const assignments = party.team_assignments || [];
      const staffCount = assignments.length;
      return (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '0.2rem' }}>
            <span style={{
              fontSize: '0.74rem',
              fontWeight: 800,
              padding: '0.15rem 0.5rem',
              borderRadius: '4px',
              background: staffCount > 0 ? 'rgba(167, 139, 250, 0.18)' : 'rgba(245, 158, 11, 0.18)',
              color: staffCount > 0 ? '#a78bfa' : '#fbbf24',
              border: `1px solid ${staffCount > 0 ? 'rgba(167, 139, 250, 0.35)' : 'rgba(245, 158, 11, 0.35)'}`
            }}>
              👥 {staffCount > 0 ? `${staffCount} Personnel Assigned` : '⚠️ Personnel Pending'}
            </span>
          </div>
          {staffCount > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', marginTop: '0.25rem' }}>
              {assignments.slice(0, 3).map((a, i) => (
                <div key={i} style={{ fontSize: '0.74rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                  <span style={{ fontWeight: 700, color: '#a78bfa', fontSize: '0.68rem', background: 'rgba(167,139,250,0.12)', padding: '0.05rem 0.35rem', borderRadius: '3px' }}>
                    {a.role_in_party}:
                  </span>
                  <span style={{ color: 'var(--text-secondary, #64748b)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '180px' }} title={a.employee_name}>
                    {a.employee_name}
                  </span>
                </div>
              ))}
              {assignments.length > 3 && (
                <div style={{ fontSize: '0.68rem', color: '#94a3b8', fontStyle: 'italic' }}>
                  +{assignments.length - 3} more assigned
                </div>
              )}
            </div>
          ) : (
            <div style={{ fontSize: '0.72rem', color: '#94a3b8', fontStyle: 'italic' }}>
              Click S07 to assign team
            </div>
          )}
        </div>
      );
    }

    if (stageId === 's08') {
      const preFlightGates = [approvals.s01, approvals.tier, approvals.s05, approvals.s06, approvals.s07];
      const passedCount = preFlightGates.filter(Boolean).length;
      const isAllReady = passedCount === 5;
      const rawStatus = party.activation_status || party.operational_status?.status || party.party_status || party.final_status || 'Draft';
      const substage = party.activation_substage || party.operational_status?.substage || '';

      const stObj = B2B_OPERATIONAL_STATUSES?.find(s => s.id === rawStatus) || {
        label: rawStatus === 'Active' ? '🟢 Active' : (rawStatus === 'Draft' ? '📝 Draft' : rawStatus),
        color: rawStatus === 'Active' ? '#16a34a' : (rawStatus === 'Draft' ? '#94a3b8' : '#d97706'),
        bg: rawStatus === 'Active' ? 'rgba(22, 163, 74, 0.15)' : 'rgba(100, 116, 139, 0.15)',
        border: rawStatus === 'Active' ? '#16a34a' : '#64748b'
      };

      return (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
            <span style={{
              fontSize: '0.74rem',
              fontWeight: 800,
              padding: '0.15rem 0.5rem',
              borderRadius: '4px',
              background: isAllReady ? 'rgba(16,185,129,0.2)' : 'rgba(245,158,11,0.2)',
              color: isAllReady ? '#34d399' : '#fbbf24'
            }}>
              {isAllReady ? '5/5 Pre-Flight Ready' : `${passedCount}/5 Gates Pending`}
            </span>
            <span style={{
              fontSize: '0.72rem',
              fontWeight: 800,
              padding: '0.15rem 0.5rem',
              borderRadius: '4px',
              background: stObj.bg,
              color: stObj.color,
              border: `1px solid ${stObj.border}`
            }}>
              {stObj.label}
            </span>
            {substage && (
              <span style={{
                fontSize: '0.68rem',
                fontWeight: 700,
                padding: '0.12rem 0.45rem',
                borderRadius: '4px',
                background: 'rgba(255, 255, 255, 0.08)',
                color: 'var(--text-secondary, #94a3b8)',
                border: '1px solid var(--border-light, #cbd5e1)'
              }}>
                {substage}
              </span>
            )}
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <div style={{
      background: 'var(--bg-surface)',
      borderRadius: '12px',
      border: '1px solid var(--border-light)',
      padding: '1.25rem',
      marginBottom: '1.5rem',
      boxShadow: '0 2px 10px rgba(0,0,0,0.12)'
    }}>
      {/* Header bar */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '1rem',
        marginBottom: '1rem',
        borderBottom: '1px solid var(--border-light)',
        paddingBottom: '0.85rem'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <span style={{
              fontSize: '0.78rem',
              fontWeight: 800,
              padding: '0.25rem 0.65rem',
              borderRadius: '4px',
              background: meta.badgeBg,
              color: meta.badgeColor,
              letterSpacing: '0.04em'
            }}>
              {meta.badge}
            </span>
            <h3 style={{ fontSize: '1.15rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
              {meta.title}
            </h3>
          </div>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', margin: '0.35rem 0 0 0' }}>
            {meta.desc}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          {/* Action button if S01 */}
          {stageId === 's01' && onNewParty && (
            <button
              type="button"
              onClick={onNewParty}
              style={{
                padding: '0.55rem 1.15rem',
                background: 'linear-gradient(135deg, #10b981, #059669)',
                border: 'none',
                borderRadius: '8px',
                color: '#fff',
                fontWeight: 700,
                cursor: 'pointer',
                fontSize: '0.84rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                boxShadow: '0 2px 8px rgba(16,185,129,0.3)'
              }}
            >
              <Plus size={15} /> + Direct Partner Entry (Without Lead)
            </button>
          )}

          {/* S01 Import CSV */}
          {stageId === 's01' && (
            <button
              type="button"
              onClick={() => setShowImportModal(true)}
              style={{
                padding: '0.55rem 1.05rem',
                background: 'rgba(56, 189, 248, 0.12)',
                border: '1px solid rgba(56, 189, 248, 0.4)',
                borderRadius: '8px',
                color: '#38bdf8',
                fontWeight: 700,
                cursor: 'pointer',
                fontSize: '0.84rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                boxShadow: '0 2px 8px rgba(56, 189, 248, 0.15)'
              }}
              title="Bulk import channel partners from Excel (.xlsx) or CSV (S01 to S08)"
            >
              <Upload size={15} /> Import S01 (Excel/CSV)
            </button>
          )}

          {/* S07 Bulk Assign & Transfer Buttons */}
          {isS07BulkEnabled && (
            <>
              <button
                type="button"
                onClick={() => openS07BulkModal('ASSIGN')}
                style={{
                  padding: '0.55rem 1rem',
                  background: 'linear-gradient(135deg, #7c3aed, #6d28d9)',
                  border: 'none',
                  borderRadius: '8px',
                  color: '#fff',
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontSize: '0.84rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  boxShadow: '0 2px 8px rgba(124, 58, 237, 0.25)'
                }}
                title="Bulk assign team roles across selected or filtered S07 parties"
              >
                <UserPlus size={15} /> Bulk Assign
              </button>
              <button
                type="button"
                onClick={() => openS07BulkModal('TRANSFER')}
                style={{
                  padding: '0.55rem 1rem',
                  background: 'rgba(37, 99, 235, 0.14)',
                  border: '1px solid rgba(37, 99, 235, 0.4)',
                  borderRadius: '8px',
                  color: '#2563eb',
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontSize: '0.84rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem'
                }}
                title="Transfer S07 parties from one employee to another in bulk"
              >
                <ArrowRightLeft size={15} /> Bulk Transfer
              </button>
            </>
          )}

          {/* Export CSV for Current Stage */}
          <button
            type="button"
            onClick={handleExportStageCSV}
            style={{
              padding: '0.55rem 1.05rem',
              background: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid var(--border-light, rgba(255, 255, 255, 0.12))',
              borderRadius: '8px',
              color: 'var(--text-primary, #fff)',
              fontWeight: 600,
              cursor: 'pointer',
              fontSize: '0.84rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem'
            }}
            title={`Export ${meta.badge} parties to CSV`}
          >
            <Download size={15} /> Export {stageId === 's01' ? 'S01 CSV' : 'CSV'}
          </button>

          {/* Table / Tiles View Toggle beside Export CSV */}
          <TableViewToggle view={tableView} onChange={setTableView} />
        </div>
      </div>

      {/* Filter and search control toolbar */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '0.6rem',
        marginBottom: '1rem'
      }}>
        {/* Left group: Search input + Channel Tier + State + State-Dependent District + Clear */}
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', flex: '1 1 520px' }}>
          <div style={{ position: 'relative', minWidth: '220px', flex: '1 1 240px', maxWidth: '340px' }}>
            <Search size={16} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder={isS07 ? 'Search firm, code, mobile, district, team member...' : 'Search firm, code, mobile, district, GSTIN...'}
              style={{
                width: '100%',
                padding: '0.45rem 0.75rem 0.45rem 2.2rem',
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-light)',
                borderRadius: '8px',
                color: 'var(--text-primary)',
                fontSize: '0.84rem'
              }}
            />
          </div>

          <select
            value={tierFilter}
            onChange={e => { setTierFilter(e.target.value); setCurrentPage(1); }}
            style={{
              minHeight: '34px',
              padding: '0.35rem 0.65rem',
              borderRadius: '8px',
              border: '1px solid var(--border-light)',
              background: 'var(--bg-primary)',
              color: 'var(--text-primary)',
              fontSize: '0.8rem',
              fontWeight: 600
            }}
            title="Filter by Channel Tier"
          >
            <option value="ALL">All Channel Tiers</option>
            {tierOptions.map(tier => (
              <option key={tier} value={tier}>{tier}</option>
            ))}
          </select>

          <select
            value={stateFilter}
            onChange={e => handleStateSelectChange(e.target.value)}
            style={{
              minHeight: '34px',
              padding: '0.35rem 0.65rem',
              borderRadius: '8px',
              border: '1px solid var(--border-light)',
              background: 'var(--bg-primary)',
              color: 'var(--text-primary)',
              fontSize: '0.8rem',
              fontWeight: 600
            }}
            title="Filter by State"
          >
            <option value="ALL">All States ({stateOptions.length})</option>
            {stateOptions.map(st => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>

          <select
            value={stateFilter === 'ALL' ? 'ALL' : districtFilter}
            onChange={e => { setDistrictFilter(e.target.value); setCurrentPage(1); }}
            disabled={stateFilter === 'ALL'}
            style={{
              minHeight: '34px',
              padding: '0.35rem 0.65rem',
              borderRadius: '8px',
              border: '1px solid var(--border-light)',
              background: 'var(--bg-primary)',
              color: stateFilter === 'ALL' ? 'var(--text-secondary)' : 'var(--text-primary)',
              opacity: stateFilter === 'ALL' ? 0.65 : 1,
              cursor: stateFilter === 'ALL' ? 'not-allowed' : 'pointer',
              fontSize: '0.8rem',
              fontWeight: 600
            }}
            title={stateFilter === 'ALL' ? 'Select a State first to filter by District' : `Filter by District in ${stateFilter}`}
          >
            <option value="ALL">
              {stateFilter === 'ALL' ? 'Select State for District' : `All Districts (${districtOptions.length})`}
            </option>
            {districtOptions.map(dist => (
              <option key={dist} value={dist}>{dist}</option>
            ))}
          </select>

          {hasAnyActiveFilter && (
            <button
              type="button"
              onClick={handleClearAllFilters}
              style={{
                minHeight: '34px',
                padding: '0.35rem 0.7rem',
                borderRadius: '8px',
                border: '1px solid rgba(239,68,68,0.4)',
                background: 'rgba(239,68,68,0.12)',
                color: '#f87171',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem'
              }}
              title="Clear all active search and filter criteria"
            >
              <RotateCcw size={13} /> Clear Filters
            </button>
          )}
        </div>

        {/* Status filter pills & Tier toggle */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          {meta.filterTiers && (
            <button
              type="button"
              onClick={() => setOnlyStageTier(prev => !prev)}
              style={{
                padding: '0.4rem 0.75rem',
                borderRadius: '6px',
                border: '1px solid var(--border-light)',
                background: onlyStageTier ? 'rgba(59,130,246,0.15)' : 'transparent',
                color: onlyStageTier ? '#60a5fa' : 'var(--text-secondary)',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              {onlyStageTier ? `Filter: ${meta.filterTiers[0]}s Only` : 'Showing All Tiers'}
            </button>
          )}

          <div style={{ display: 'inline-flex', background: 'var(--bg-primary)', padding: '0.2rem', borderRadius: '8px', border: '1px solid var(--border-light)' }}>
            <button
              type="button"
              onClick={() => setStatusFilter('ALL')}
              style={{
                padding: '0.35rem 0.75rem',
                border: 'none',
                borderRadius: '6px',
                background: statusFilter === 'ALL' ? (meta.badgeColor || 'var(--accent-color, #2563eb)') : 'transparent',
                color: statusFilter === 'ALL' ? '#ffffff' : 'var(--text-secondary)',
                fontWeight: 700,
                fontSize: '0.78rem',
                cursor: 'pointer'
              }}
            >
              All ({totalCount})
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('PENDING')}
              style={{
                padding: '0.35rem 0.75rem',
                border: 'none',
                borderRadius: '6px',
                background: statusFilter === 'PENDING' ? 'rgba(245,158,11,0.2)' : 'transparent',
                color: statusFilter === 'PENDING' ? '#d97706' : 'var(--text-secondary)',
                fontWeight: 700,
                fontSize: '0.78rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem'
              }}
            >
              <Clock size={12} /> Pending ({pendingCount})
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('APPROVED')}
              style={{
                padding: '0.35rem 0.75rem',
                border: 'none',
                borderRadius: '6px',
                background: statusFilter === 'APPROVED' ? 'rgba(16,185,129,0.2)' : 'transparent',
                color: statusFilter === 'APPROVED' ? '#059669' : 'var(--text-secondary)',
                fontWeight: 700,
                fontSize: '0.78rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem'
              }}
            >
              <CheckCircle2 size={12} /> Approved ({approvedCount})
            </button>
          </div>

          <div style={{ minWidth: '200px', maxWidth: '260px' }}>
            <UniversalBranchSelect
              mode="filter"
              value={companyFilter}
              onChange={val => setCompanyFilter(val || 'ALL')}
              branches={dynamicBranches}
              allValue="ALL"
              allLabel="All Branches"
              title="FILTER BY BRANCH"
              triggerStyle={{
                minHeight: '34px',
                padding: '0.25rem 0.6rem',
                borderRadius: '8px'
              }}
            />
          </div>

          {isS07 && (
            <select
              value={s07EmployeeFilter}
              onChange={e => { setS07EmployeeFilter(e.target.value); setCurrentPage(1); }}
              style={{
                minHeight: '34px',
                padding: '0.35rem 0.7rem',
                borderRadius: '8px',
                border: '1px solid var(--border-light)',
                background: 'var(--bg-primary)',
                color: 'var(--text-primary)',
                fontSize: '0.8rem',
                fontWeight: 600,
                maxWidth: '240px'
              }}
              title="Filter S07 parties by assigned sales/service team member"
            >
              <option value="ALL">All Assigned Staff</option>
              <option value="UNASSIGNED">⚠️ Unassigned / No Team</option>
              {s07EmployeeOptions.map(emp => (
                <option key={emp.name} value={emp.name}>
                  {emp.name} ({emp.count})
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* S07 Bulk Action Feedback Banner */}
      {isS07 && bulkBanner && (
        <div
          style={{
            marginBottom: '0.85rem',
            padding: '0.65rem 0.9rem',
            borderRadius: '8px',
            background: bulkBanner.type === 'success' ? 'rgba(16, 185, 129, 0.14)' : 'rgba(245, 158, 11, 0.14)',
            border: `1px solid ${bulkBanner.type === 'success' ? 'rgba(16, 185, 129, 0.4)' : 'rgba(245, 158, 11, 0.45)'}`,
            color: bulkBanner.type === 'success' ? '#059669' : '#b45309',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
            fontSize: '0.82rem',
            fontWeight: 700
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
            <CheckCircle2 size={16} />
            {bulkBanner.text}
          </span>
          <button
            type="button"
            onClick={() => setBulkBanner(null)}
            style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
            aria-label="Dismiss notification"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Table Container */}
      <div style={{
        border: '1px solid var(--border-light)',
        borderRadius: '10px 10px 0 0',
        overflowX: 'auto',
        overflowY: 'auto',
        maxHeight: 'calc(100vh - 280px)',
        position: 'relative'
      }}>
        <MobileTableView id="Party/StageDataTable-1" view={tableView} hideToggle={true}><table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.84rem' }}>
          <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--table-header-bg, #e2e8f0)' }}>
            <tr style={{ borderBottom: '1px solid var(--border-light, #cbd5e1)', color: 'var(--table-header-text, #1e293b)' }}>
              {isS07BulkEnabled && (
                <th style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--table-header-bg, #e2e8f0)', padding: '0.75rem 0.65rem', width: '42px', textAlign: 'center' }}>
                  <input
                    type="checkbox"
                    checked={isAllS07PageSelected}
                    onChange={handleToggleS07PageAll}
                    title="Select all parties on this page"
                    aria-label="Select all parties on this page"
                    style={{ cursor: 'pointer', width: '15px', height: '15px' }}
                  />
                </th>
              )}
              <th style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--table-header-bg, #e2e8f0)', padding: '0.75rem 0.9rem', fontWeight: 700 }}>Universal Code</th>
              <th style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--table-header-bg, #e2e8f0)', padding: '0.75rem 0.9rem', fontWeight: 700 }}>Our Company</th>
              <th style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--table-header-bg, #e2e8f0)', padding: '0.75rem 0.9rem', fontWeight: 700 }}>Firm &amp; Legal Name</th>
              <th style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--table-header-bg, #e2e8f0)', padding: '0.75rem 0.9rem', fontWeight: 700 }}>Channel Tier</th>
              <th style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--table-header-bg, #e2e8f0)', padding: '0.75rem 0.9rem', fontWeight: 700 }}>Contact &amp; Location</th>
              <th style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--table-header-bg, #e2e8f0)', padding: '0.75rem 0.9rem', fontWeight: 700 }}>{meta.col5Title}</th>
              <th style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--table-header-bg, #e2e8f0)', padding: '0.75rem 0.9rem', fontWeight: 700 }}>Stage Status</th>
              <th style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--table-header-bg, #e2e8f0)', padding: '0.75rem 0.6rem', fontWeight: 700, textAlign: 'center', width: '90px' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {displayedParties.length === 0 ? (
              <tr>
                <td colSpan={isS07BulkEnabled ? 9 : 8} style={{ padding: '2.5rem 1rem', textAlign: 'center' }}>
                  <div style={{ color: 'var(--text-primary)', fontWeight: 700, fontSize: '0.98rem', marginBottom: '0.3rem' }}>
                    No channel partners found.
                  </div>
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.82rem', margin: 0 }}>
                    {searchTerm ? `No records match search term "${searchTerm}".` : 'No channel partner records currently match this filter criteria.'}
                  </p>
                  {hasAnyActiveFilter && (
                    <button
                      type="button"
                      onClick={handleClearAllFilters}
                      style={{
                        marginTop: '0.75rem',
                        padding: '0.4rem 0.85rem',
                        background: 'rgba(59,130,246,0.15)',
                        border: '1px solid #3b82f6',
                        borderRadius: '6px',
                        color: '#60a5fa',
                        fontWeight: 600,
                        fontSize: '0.78rem',
                        cursor: 'pointer'
                      }}
                    >
                      Clear Filters
                    </button>
                  )}
                </td>
              </tr>
            ) : (
              paginatedParties.map(party => {
                const approvals = partyApprovalMap.get(party.id) || {};
                const isApproved = meta.checkApproval(approvals);
                const isSelected = activePartyId === party.id;
                const isBulkChecked = isS07BulkEnabled && selectedS07IdSet.has(party.id);

                // Tier badge colors with high-contrast text for both themes
                const tierColors = {
                  'Distributor': { bg: 'rgba(139,92,246,0.15)', text: '#7c3aed', border: 'rgba(139,92,246,0.4)' },
                  'Dealer': { bg: 'rgba(37,99,235,0.15)', text: '#2563eb', border: 'rgba(37,99,235,0.4)' },
                  'Sub-Dealer': { bg: 'rgba(13,148,136,0.15)', text: '#0d9488', border: 'rgba(13,148,136,0.4)' }
                };
                const tierConfig = tierColors[party.party_type] || tierColors['Dealer'];

                return (
                  <tr
                    key={party.id}
                    style={{
                      borderBottom: '1px solid var(--border-light)',
                      background: isBulkChecked ? 'rgba(124,58,237,0.08)' : isSelected ? 'rgba(16,185,129,0.08)' : 'transparent',
                      borderLeft: isSelected ? '3px solid #10b981' : isBulkChecked ? '3px solid #7c3aed' : '3px solid transparent',
                      transition: 'background 0.15s'
                    }}
                  >
                    {isS07BulkEnabled && (
                      <td style={{ padding: '0.75rem 0.65rem', textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={isBulkChecked}
                          onChange={() => handleToggleS07Row(party.id)}
                          aria-label={`Select ${party.firm_name}`}
                          style={{ cursor: 'pointer', width: '15px', height: '15px' }}
                        />
                      </td>
                    )}
                    {/* Universal Code */}
                    <td style={{ padding: '0.75rem 0.9rem', fontWeight: 700, color: '#38bdf8' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                        <span>{party.party_universal_code || `PRT-${party.id?.slice(0, 6)}`}</span>
                        {party.source_lead_id && (
                          <span style={{ fontSize: '0.68rem', padding: '0.1rem 0.35rem', borderRadius: '4px', background: 'rgba(56,189,248,0.2)', color: '#38bdf8', fontWeight: 700 }} title="Transferred from Lead Stage 07">
                            S00
                          </span>
                        )}
                        {(party.external_sap_code || party.meta?.external_sap_code) && (
                          <span style={{ fontSize: '0.66rem', padding: '0.08rem 0.35rem', borderRadius: '4px', background: 'rgba(99,102,241,0.15)', color: '#818cf8', fontWeight: 700, border: '1px solid rgba(99,102,241,0.3)' }} title="Tenant Software / Custom ERP ID">
                            ERP: {party.external_sap_code || party.meta?.external_sap_code}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Our Company */}
                    <td style={{ padding: '0.75rem 0.9rem' }}>
                      <span style={{
                        fontSize: '0.74rem',
                        fontWeight: 800,
                        padding: '0.2rem 0.55rem',
                        borderRadius: '5px',
                        background: (party.our_company === 'NSTL' || party.our_company === 'NSTLP') ? 'rgba(236,72,153,0.15)' : 'rgba(245,158,11,0.15)',
                        color: (party.our_company === 'NSTL' || party.our_company === 'NSTLP') ? '#ec4899' : '#f59e0b',
                        border: `1px solid ${(party.our_company === 'NSTL' || party.our_company === 'NSTLP') ? 'rgba(236,72,153,0.35)' : 'rgba(245,158,11,0.35)'}`
                      }}>
                        {(party.our_company === 'NSTL' || party.our_company === 'NSTLP') ? 'NSTLP' : (party.our_company || 'NSMLR')}
                      </span>
                    </td>

                    {/* Firm Name */}
                    <td style={{ padding: '0.75rem 0.9rem' }}>
                      <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                        {party.firm_name}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                        {party.legal_name && party.legal_name !== party.firm_name ? party.legal_name : (party.contact_person_name_1 || party.owner_name || 'Sole Entity')}
                      </div>
                    </td>

                    {/* Tier */}
                    <td style={{ padding: '0.75rem 0.9rem' }}>
                      <span style={{
                        fontSize: '0.74rem',
                        fontWeight: 800,
                        padding: '0.2rem 0.55rem',
                        borderRadius: '5px',
                        background: tierConfig.bg,
                        color: tierConfig.text,
                        border: `1px solid ${tierConfig.border}`
                      }}>
                        {party.party_type}
                      </span>
                    </td>

                    {/* Contact & Location */}
                    <td style={{ padding: '0.75rem 0.9rem' }}>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center' }}>
                        <MaskedPhoneDisplay phone={party.primary_mobile || party.biz_contact_no_1 || party.contact_mobile_1_1} size="sm" />
                      </div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.25rem', marginTop: '0.2rem' }}>
                        <MapPin size={11} className="text-sky-400" />
                        <span>{party.district_name || 'District'}{party.state_name ? `, ${party.state_name}` : ''}</span>
                      </div>
                    </td>

                    {/* Stage Details (Column 5) */}
                    <td style={{ padding: '0.75rem 0.9rem' }}>
                      {renderStageCol5(party, approvals)}
                    </td>

                    {/* Stage Status & Last Emp / Timestamp */}
                    <td style={{ padding: '0.75rem 0.9rem' }}>
                      {(() => {
                        const stageAudit = party.stage_audit?.[stageId];
                        const rawVal = party.meta_stages?.[stageId] || party.meta?.stages?.[stageId] || stageAudit?.status;
                        const isDraft = rawVal === 'DRAFT' || stageAudit?.status === 'DRAFT';
                        const isPartial = rawVal === 'PARTIAL' || stageAudit?.status === 'PARTIAL';
                        const isConfirmed = isApproved && !isDraft && !isPartial;

                        if (stageId === 's08') {
                          const actStatus = party.activation_status || party.operational_status?.status || party.party_status || party.final_status || 'Draft';
                          const isLive = actStatus === 'Active';
                          const isHold = actStatus === 'Hold';
                          const isLost = actStatus === 'Lost';
                          const isBanned = actStatus === 'Blacklisted';

                          return (
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.3rem',
                              padding: '0.22rem 0.6rem',
                              borderRadius: '5px',
                              fontSize: '0.74rem',
                              fontWeight: 800,
                              background: isLive ? 'rgba(16,185,129,0.2)' : isHold ? 'rgba(217,119,6,0.18)' : isLost ? 'rgba(220,38,38,0.18)' : isBanned ? 'rgba(0,0,0,0.25)' : isPartial ? 'rgba(245,158,11,0.2)' : isDraft ? 'rgba(100,116,139,0.18)' : 'rgba(245,158,11,0.2)',
                              color: isLive ? '#34d399' : isHold ? '#fbbf24' : isLost ? '#f87171' : isBanned ? '#ef4444' : isPartial ? '#f59e0b' : isDraft ? '#94a3b8' : '#fbbf24',
                              border: isDraft ? '1px dashed #64748b' : isPartial ? '1px solid #f59e0b' : 'none'
                            }}>
                              {isLive ? <CheckCircle2 size={12} /> : isPartial ? <AlertTriangle size={12} /> : isDraft ? <FileText size={12} /> : <Clock size={12} />}
                              {isConfirmed ? `✓ ${actStatus}` : isPartial ? `⚡ Partial ${actStatus}` : isDraft ? `📝 Draft ${actStatus}` : '⏳ Pending Activation'}
                            </span>
                          );
                        }

                        if (isDraft) {
                          return (
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.3rem',
                              padding: '0.22rem 0.6rem',
                              borderRadius: '5px',
                              fontSize: '0.74rem',
                              fontWeight: 800,
                              background: 'rgba(100,116,139,0.18)',
                              color: '#94a3b8',
                              border: '1px dashed #64748b'
                            }}>
                              <FileText size={12} /> 📝 Draft Saved
                            </span>
                          );
                        }

                        if (isPartial) {
                          return (
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.3rem',
                              padding: '0.22rem 0.6rem',
                              borderRadius: '5px',
                              fontSize: '0.74rem',
                              fontWeight: 800,
                              background: 'rgba(245,158,11,0.2)',
                              color: '#f59e0b',
                              border: '1px solid #f59e0b'
                            }}>
                              <AlertTriangle size={12} /> ⚡ Partial
                            </span>
                          );
                        }

                        return (
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.3rem',
                            padding: '0.22rem 0.6rem',
                            borderRadius: '5px',
                            fontSize: '0.74rem',
                            fontWeight: 800,
                            background: isConfirmed ? 'rgba(16,185,129,0.2)' : 'rgba(100,116,139,0.12)',
                            color: isConfirmed ? '#34d399' : '#94a3b8'
                          }}>
                            {isConfirmed ? <CheckCircle2 size={12} /> : <Clock size={12} />}
                            {isConfirmed ? '✓ Approved' : '⏳ Pending'}
                          </span>
                        );
                      })()}

                      {/* Last Employee & Timestamp for this stage */}
                      {party.stage_audit?.[stageId] ? (
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary, #94a3b8)', marginTop: '0.3rem', display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                          <div>
                            by <strong style={{ color: 'var(--text-primary, #fff)' }}>{party.stage_audit[stageId].emp_name}</strong>
                          </div>
                          <div style={{ fontSize: '0.67rem', color: '#38bdf8', fontFamily: 'monospace' }}>
                            {party.stage_audit[stageId].timestamp}
                          </div>
                        </div>
                      ) : party.last_activity ? (
                        <div style={{ fontSize: '0.68rem', color: '#64748b', marginTop: '0.25rem' }}>
                          Updated: {party.last_activity.timestamp}
                        </div>
                      ) : null}
                    </td>

                    {/* Compact Icon Action Buttons */}
                    <td style={{ padding: '0.5rem 0.6rem', textAlign: 'center', width: '90px' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', justifyContent: 'center' }}>
                        <button
                          type="button"
                          title={isApproved ? `Edit / View ${party.firm_name}` : `Configure Stage for ${party.firm_name}`}
                          onClick={() => onSelectParty(party)}
                          style={{
                            width: '32px',
                            height: '32px',
                            borderRadius: '7px',
                            background: isApproved ? meta.badgeBg : (meta.badgeColor || '#2563eb'),
                            border: isApproved ? `1px solid ${meta.badgeColor}` : 'none',
                            color: isApproved ? meta.badgeColor : '#ffffff',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            boxShadow: isApproved ? 'none' : `0 2px 6px ${meta.badgeBg}`,
                            transition: 'all 0.15s'
                          }}
                        >
                          {isApproved ? <Eye size={15} /> : <ArrowRight size={15} />}
                        </button>
                        {onDeleteParty && (
                          <button
                            type="button"
                            title={`Delete ${party.firm_name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteParty(party);
                            }}
                            style={{
                              width: '32px',
                              height: '32px',
                              borderRadius: '7px',
                              background: 'rgba(239, 68, 68, 0.12)',
                              border: '1px solid rgba(239, 68, 68, 0.35)',
                              color: '#ef4444',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                              transition: 'all 0.15s'
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.background = '#ef4444';
                              e.currentTarget.style.color = '#ffffff';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.background = 'rgba(239, 68, 68, 0.12)';
                              e.currentTarget.style.color = '#ef4444';
                            }}
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table></MobileTableView>
      </div>

      {/* Floating Bulk Action Bar for S07 */}
      {isS07BulkEnabled && selectedS07Parties.length > 0 && (
        <div
          style={{
            position: 'sticky',
            bottom: '1rem',
            zIndex: 40,
            margin: '0.75rem auto 0.25rem auto',
            maxWidth: '760px',
            background: 'rgba(15, 23, 42, 0.96)',
            backdropFilter: 'blur(8px)',
            border: '1.5px solid #7c3aed',
            borderRadius: '12px',
            padding: '0.65rem 1.1rem',
            boxShadow: '0 8px 30px rgba(0,0,0,0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.75rem',
            color: '#fff'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, fontSize: '0.84rem', flexWrap: 'wrap' }}>
            <span style={{ padding: '0.2rem 0.55rem', background: '#7c3aed', borderRadius: '6px', fontSize: '0.8rem' }}>
              {selectedS07Parties.length}
            </span>
            <span>Parties Selected</span>
            {displayedParties.length > selectedS07Parties.length && (
              <button
                type="button"
                onClick={() => setSelectedS07Ids(displayedParties.map(p => p.id))}
                style={{
                  background: 'rgba(56, 189, 248, 0.15)',
                  border: '1px solid rgba(56, 189, 248, 0.4)',
                  color: '#38bdf8',
                  borderRadius: '6px',
                  padding: '0.22rem 0.55rem',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Select All Filtered ({displayedParties.length})
              </button>
            )}
          </div>

          <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => openS07BulkModal('ASSIGN')}
              style={{
                padding: '0.42rem 0.85rem',
                background: '#7c3aed',
                border: 'none',
                color: '#fff',
                borderRadius: '6px',
                fontWeight: 700,
                fontSize: '0.78rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem'
              }}
            >
              <UserPlus size={13} /> Bulk Assign
            </button>
            <button
              type="button"
              onClick={() => openS07BulkModal('TRANSFER')}
              style={{
                padding: '0.42rem 0.85rem',
                background: '#2563eb',
                border: 'none',
                color: '#fff',
                borderRadius: '6px',
                fontWeight: 700,
                fontSize: '0.78rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem'
              }}
            >
              <ArrowRightLeft size={13} /> Bulk Transfer
            </button>
            <button
              type="button"
              onClick={() => setSelectedS07Ids([])}
              style={{
                padding: '0.42rem 0.7rem',
                background: 'transparent',
                border: '1px solid rgba(255,255,255,0.2)',
                color: '#cbd5e1',
                borderRadius: '6px',
                fontSize: '0.78rem',
                cursor: 'pointer'
              }}
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Unified Standard Bottom Page Navigation */}
      <StandardTablePagination
        currentPage={validCurrentPage}
        totalRecords={totalRecords}
        pageSize={pageSize === 'All' ? 100000 : Number(pageSize)}
        onPageChange={setCurrentPage}
        onPageSizeChange={setPageSize}
        style={{ borderRadius: '0 0 10px 10px' }}
      />

      {/* Bulk Import Modal */}
      {showImportModal && (
        <PartyImportModal
          isOpen={showImportModal}
          onClose={() => setShowImportModal(false)}
          onImportSuccess={() => {
            if (typeof refreshData === 'function') refreshData();
          }}
          existingParties={parties}
          tenantId={tenantId}
          userName={userName}
        />
      )}

      {/* S07 Bulk Team Assign & Transfer Modal */}
      {isS07BulkEnabled && showBulkS07Modal && (
        <S07BulkTeamModal
          key={`${bulkS07InitialTab}:${selectedS07Parties.length}`}
          isOpen={showBulkS07Modal}
          initialTab={bulkS07InitialTab}
          onClose={() => setShowBulkS07Modal(false)}
          selectedParties={selectedS07Parties}
          filteredParties={displayedParties}
          employees={employees}
          tenantId={tenantId}
          userName={userName}
          onSuccess={async (res, opts = {}) => {
            if (typeof refreshData === 'function') {
              await refreshData(true);
            }
            if (!opts.keepModalOpen) {
              setSelectedS07Ids([]);
            }
            setBulkBanner({
              type: (res?.errors?.length || 0) > 0 ? 'warning' : 'success',
              text: `S07 Bulk Update Complete: ${res?.updatedCount || 0} updated${res?.unchangedCount ? `, ${res.unchangedCount} unchanged` : ''}${(res?.errors?.length || 0) > 0 ? `, ${res.errors.length} warning(s)` : ''}.`
            });
          }}
        />
      )}
    </div>
  );
}
