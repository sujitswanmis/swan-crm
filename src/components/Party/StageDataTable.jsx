'use client';

import { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import MobileCopyId from '@/components/common/MobileCopyId';
import { PartyTable } from './PartyMasterDashboard';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import React, { useState, useMemo, useEffect } from 'react';
import {
  Search, Filter, CheckCircle2, Clock, AlertCircle, ArrowRight,
  Building2, ShieldCheck, Check, Plus, ExternalLink, RefreshCw,
  Users, MapPin, Phone, Shield, ChevronRight, Trash2, Eye,
  Upload, Download, FileText, AlertTriangle, ArrowRightLeft, UserPlus, X, RotateCcw
} from 'lucide-react';
import MaskedPhoneDisplay from '@/components/common/MaskedPhoneDisplay';
import { buildPartyContactEntries, extractAllPartyPhones } from './partyContactUtils';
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
  const stageText = 'color-mix(in srgb, ' + meta.badgeColor + ' 40%, var(--spc-view-text))';
  const stageFill = 'color-mix(in srgb, ' + meta.badgeColor + ' 54%, #0f172a)';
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
      const phone = extractAllPartyPhones(p).join(' ').toLowerCase();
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
          <div className="font-semibold text-ink tabular-nums">
            GSTIN:{' '}
            <span className={party.gstin ? 'text-[var(--spc-view-info)] font-mono' : 'text-muted'}>
              {party.gstin || 'Not Provided'}
            </span>
          </div>
          <div className="text-[11.5px] text-muted mt-0.5">
            {party.source_lead_id ? (
              <span className="text-[var(--spc-view-info)] inline-flex items-center gap-1">
                <ExternalLink size={11} /> Lead Transferred (S00)
              </span>
            ) : (
              <span className="text-muted">Direct Onboarding</span>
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
          <div className={`font-bold ${party.zone ? 'text-[var(--spc-view-info)]' : 'text-[var(--spc-view-warning)]'}`}>
            {party.zone || '⚠️ Zone Unassigned'}
          </div>
          <div className="text-[11.5px] text-muted mt-0.5">
            {party.billing_route_type === 'DIRECT_COMPANY_BILLING'
              ? '🏢 Direct Company'
              : party.billing_route_type === 'DEALER_BILLED'
              ? '🏬 Dealer Billed'
              : '👑 Distributor Billed'}
          </div>
          {assignedDistricts.length > 0 && (
            <div className="flex gap-1 flex-wrap mt-1">
              {assignedDistricts.slice(0, 3).map((d, i) => (
                <span key={i} className="text-[11px] px-1.5 py-0.5 rounded bg-sky-500/15 text-[var(--spc-view-info)] font-semibold">
                  📍 {d}
                </span>
              ))}
              {assignedDistricts.length > 3 && (
                <span className="text-[11px] text-muted font-semibold tabular-nums">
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
          <div className={`font-semibold ${party.parent_distributor_id ? 'text-[var(--spc-view-success)]' : 'text-[var(--spc-view-warning)]'}`}>
            👑 {party.parent_distributor_name || (party.parent_distributor_id ? 'Assigned Distributor' : '⚠️ Parent Pending')}
          </div>
          <div className="text-[11.5px] text-muted mt-0.5 tabular-nums">
            {party.showroom_area_sqft ? `${party.showroom_area_sqft} sqft` : '2,500 sqft'} • {party.dealership_type || 'EXCLUSIVE'}
          </div>
        </div>
      );
    }

    if (stageId === 's04') {
      return (
        <div>
          <div className={`font-semibold ${party.parent_dealer_id ? 'text-[var(--spc-view-info)]' : 'text-[var(--spc-view-warning)]'}`}>
            🏬 {party.parent_dealer_name || (party.parent_dealer_id ? 'Assigned Dealer' : '⚠️ Parent Pending')}
          </div>
          <div className="text-[11.5px] text-muted mt-0.5">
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
      const billingTextClass = party.billing_route_type === 'DIRECT_COMPANY_BILLING'
        ? 'text-[var(--spc-view-success)]'
        : party.billing_route_type === 'DEALER_BILLED'
        ? 'text-[var(--spc-view-warning)]'
        : 'text-[var(--spc-view-info)]';

      return (
        <div>
          <div className={`font-bold ${billingTextClass}`}>
            {billingLabel}
          </div>
          <div className="text-[11.5px] text-muted mt-0.5 tabular-nums">
            Deposit: {depositAmt ? `₹${Number(depositAmt).toLocaleString('en-IN')}` : '₹0 / Nil'}
            {party.commercial_status === 'Completed' && ' • Verified'}
          </div>
          {party.billing_first_amount ? (
            <div className="text-[11px] text-muted mt-0.5 tabular-nums">
              1st Bill: <strong className="text-[var(--spc-view-info)]">₹{Number(party.billing_first_amount).toLocaleString('en-IN')}</strong>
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
          <div className="flex items-center gap-1.5 flex-wrap">
            {cat && (
              <span className={`text-[11.5px] font-extrabold px-2 py-0.5 rounded border border-solid ${
                cat === 'Implement'
                  ? 'bg-sky-500/18 text-[var(--spc-view-info)] border-sky-500/45'
                  : cat === 'Spare Part'
                  ? 'bg-amber-500/18 text-[var(--spc-view-warning)] border-amber-500/45'
                  : 'bg-emerald-500/18 text-[var(--spc-view-success)] border-emerald-500/45'
              }`}>
                {cat}
              </span>
            )}
            <span className={`font-bold tabular-nums ${authCount > 0 ? 'text-[var(--spc-view-info)]' : 'text-[var(--spc-view-warning)]'}`}>
              {authCount > 0 ? `📦 ${authCount} Products Auth.` : '⚠️ Products Pending'}
            </span>
          </div>
          <div className="text-[11.5px] text-muted mt-0.5">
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
          <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
            <span className={`text-[11.5px] font-extrabold px-2 py-0.5 rounded border border-solid tabular-nums ${
              staffCount > 0
                ? 'bg-violet-500/18 text-[var(--spc-view-violet)] border-violet-500/35'
                : 'bg-amber-500/18 text-[var(--spc-view-warning)] border-amber-500/35'
            }`}>
              👥 {staffCount > 0 ? `${staffCount} Personnel Assigned` : '⚠️ Personnel Pending'}
            </span>
          </div>
          {staffCount > 0 ? (
            <div className="flex flex-col gap-0.5 mt-1">
              {assignments.slice(0, 3).map((a, i) => (
                <div key={i} className="text-[11.5px] text-ink flex items-center gap-1">
                  <span className="font-bold text-[var(--spc-view-violet)] text-[10.5px] bg-violet-500/12 px-1.5 py-px rounded">
                    {a.role_in_party}:
                  </span>
                  <span className="text-muted whitespace-nowrap overflow-hidden text-ellipsis max-w-[180px]" title={a.employee_name}>
                    {a.employee_name}
                  </span>
                </div>
              ))}
              {assignments.length > 3 && (
                <div className="text-[11px] text-muted italic tabular-nums">
                  +{assignments.length - 3} more assigned
                </div>
              )}
            </div>
          ) : (
            <div className="text-[11.5px] text-muted italic">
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
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className={`text-[11.5px] font-extrabold px-2 py-0.5 rounded tabular-nums ${
              isAllReady
                ? 'bg-emerald-500/20 text-[var(--spc-view-success)]'
                : 'bg-amber-500/20 text-[var(--spc-view-warning)]'
            }`}>
              {isAllReady ? '5/5 Pre-Flight Ready' : `${passedCount}/5 Gates Pending`}
            </span>
            <span
              className="text-[11.5px] font-extrabold px-2 py-0.5 rounded border border-solid"
              style={{
                background: stObj.bg,
                color: stObj.color,
                borderColor: stObj.border
              }}
            >
              {stObj.label}
            </span>
            {substage && (
              <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-raised text-muted border border-solid border-line">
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
    <div className="crm-saas-card px-3.5 py-3 mb-2">
      {/* Header bar */}
      <div className="flex justify-between items-center flex-wrap gap-2 mb-2.5 border-b border-solid border-line pb-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span
              style={{ background: meta.badgeBg, color: stageText }}
              className="hidden md:inline-flex text-xs font-extrabold px-2.5 py-1 rounded tracking-wide"
            >
              {meta.badge}
            </span>
            <h3 className="text-[16px] md:text-lg font-extrabold m-0 text-ink">
              {meta.title}
            </h3>
          </div>
          <p className="hidden md:block text-muted text-[13px] mt-1 mb-0">
            {meta.desc}
          </p>
        </div>

        <div className="ml-auto flex items-center gap-2 flex-wrap w-full sm:w-auto">
          {/* Action button if S01 */}
          {stageId === 's01' && onNewParty && (
            <button
              type="button"
              onClick={onNewParty}
              className="border-0 px-4 py-2 bg-gradient-to-br from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 rounded-lg text-white font-bold cursor-pointer text-[13px] inline-flex items-center gap-1.5 shadow-sm transition"
            >
              <Plus size={15} /> <span>Direct Partner Entry (Without Lead)</span>
            </button>
          )}

          {/* S01 Import CSV */}
          {stageId === 's01' && (
            <button
              type="button"
              onClick={() => setShowImportModal(true)}
              className="px-4 py-2 bg-sky-500/12 border border-solid border-sky-400/40 rounded-lg text-[var(--spc-view-info)] hover:bg-sky-500/20 font-bold cursor-pointer text-[13px] inline-flex items-center gap-1.5 shadow-xs transition"
              title="Bulk import channel partners from Excel (.xlsx) or CSV (S01 to S08)"
            >
              <Upload size={15} /> <span>Import S01 (Excel/CSV)</span>
            </button>
          )}

          {/* S07 Bulk Assign & Transfer Buttons */}
          {isS07BulkEnabled && (
            <>
              <button
                type="button"
                onClick={() => openS07BulkModal('ASSIGN')}
                className="border-0 px-3.5 py-2 bg-gradient-to-br from-violet-600 to-violet-700 hover:from-violet-500 hover:to-violet-600 rounded-lg text-white font-bold cursor-pointer text-[13px] inline-flex items-center gap-1.5 shadow-sm transition"
                title="Bulk assign team roles across selected or filtered S07 parties"
              >
                <UserPlus size={15} /> <span>Bulk Assign</span>
              </button>
              <button
                type="button"
                onClick={() => openS07BulkModal('TRANSFER')}
                className="px-3.5 py-2 bg-blue-600/12 border border-solid border-blue-600/40 rounded-lg text-[var(--spc-view-info)] hover:bg-blue-600/20 font-bold cursor-pointer text-[13px] inline-flex items-center gap-1.5 transition"
                title="Transfer S07 parties from one employee to another in bulk"
              >
                <ArrowRightLeft size={15} /> <span>Bulk Transfer</span>
              </button>
            </>
          )}

          {/* Export CSV for Current Stage */}
          <button
            type="button"
            onClick={handleExportStageCSV}
            className="crm-saas-btn-secondary px-3.5 py-2 bg-canvas border border-solid border-line rounded-lg text-ink hover:border-accent/50 font-semibold cursor-pointer text-[13px] inline-flex items-center gap-1.5 transition"
            title={`Export ${meta.badge} parties to CSV`}
          >
            <Download size={15} /> <span>Export {stageId === 's01' ? 'S01 CSV' : 'CSV'}</span>
          </button>

          {/* Table / Tiles View Toggle beside Export CSV */}
          <TableViewToggle view={tableView} onChange={setTableView} />
        </div>
      </div>

      {/* Filter and search control toolbar */}
      <div className="flex justify-between items-center flex-wrap gap-2 sm:gap-2.5 mb-2.5">
        {/* Left group: Search input + Channel Tier + State + State-Dependent District + Clear */}
        <div className="grid grid-cols-1 gap-2 w-full sm:contents">
          <div className="relative min-w-0 w-full sm:w-auto sm:min-w-[220px] flex-1 sm:max-w-[340px]">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder={isS07 ? 'Search firm, code, mobile, district, team member...' : 'Search firm, code, mobile, district, GSTIN...'}
              className="crm-saas-input w-full py-2 pr-3 pl-9 bg-canvas border border-solid border-line rounded-lg text-ink text-[13px] outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 transition"
            />
          </div>

          <select
            value={tierFilter}
            onChange={e => { setTierFilter(e.target.value); setCurrentPage(1); }}
            className="crm-saas-input w-full sm:w-auto min-h-[34px] px-2.5 py-1.5 rounded-lg border border-solid border-line bg-canvas text-ink text-[13px] sm:text-[12.5px] font-semibold cursor-pointer outline-none focus:border-accent"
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
            className="crm-saas-input w-full sm:w-auto min-h-[34px] px-2.5 py-1.5 rounded-lg border border-solid border-line bg-canvas text-ink text-[13px] sm:text-[12.5px] font-semibold cursor-pointer outline-none focus:border-accent tabular-nums"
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
            className={`crm-saas-input w-full sm:w-auto min-h-[34px] px-2.5 py-1.5 rounded-lg border border-solid border-line bg-canvas text-[13px] sm:text-[12.5px] font-semibold outline-none focus:border-accent tabular-nums ${
              stateFilter === 'ALL' ? 'text-muted opacity-65 cursor-not-allowed' : 'text-ink cursor-pointer'
            }`}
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
              className="w-fit sm:w-auto min-h-[34px] px-2.5 py-1.5 rounded-lg border border-solid border-red-500/40 bg-red-500/12 hover:bg-red-500/20 text-[var(--spc-view-danger)] text-xs font-bold cursor-pointer inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition"
              title="Clear all active search and filter criteria"
            >
              <RotateCcw size={13} /> Clear Filters
            </button>
          )}
        </div>

        {/* Status filter pills & Tier toggle */}
        <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
          {meta.filterTiers && (
            <button
              type="button"
              onClick={() => setOnlyStageTier(prev => !prev)}
              className={`px-3 py-1.5 rounded-md border border-solid border-line text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 transition ${
                onlyStageTier
                  ? 'bg-blue-500/15 text-[var(--spc-view-info)]'
                  : 'bg-transparent text-muted hover:text-ink'
              }`}
            >
              {onlyStageTier ? `Filter: ${meta.filterTiers[0]}s Only` : 'Showing All Tiers'}
            </button>
          )}

          <div className="crm-saas-pill-track flex-nowrap overflow-x-auto no-scrollbar max-w-full sm:flex-wrap rounded-lg border border-solid border-line bg-canvas p-0.5">
            <button
              type="button"
              onClick={() => setStatusFilter('ALL')}
              style={statusFilter === 'ALL' ? { background: stageFill, color: '#ffffff' } : undefined}
              className={`border-0 px-3 py-1.5 rounded-md font-bold text-xs cursor-pointer tabular-nums whitespace-nowrap shrink-0 transition ${
                statusFilter === 'ALL' ? '' : 'bg-transparent text-muted hover:text-ink'
              }`}
            >
              All ({totalCount})
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('PENDING')}
              className={`border-0 px-3 py-1.5 rounded-md font-bold text-xs cursor-pointer inline-flex items-center gap-1 tabular-nums whitespace-nowrap shrink-0 transition ${
                statusFilter === 'PENDING'
                  ? 'bg-amber-500/20 text-[var(--spc-view-warning)]'
                  : 'bg-transparent text-muted hover:text-ink'
              }`}
            >
              <Clock size={12} /> Pending ({pendingCount})
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('APPROVED')}
              className={`border-0 px-3 py-1.5 rounded-md font-bold text-xs cursor-pointer inline-flex items-center gap-1 tabular-nums whitespace-nowrap shrink-0 transition ${
                statusFilter === 'APPROVED'
                  ? 'bg-emerald-500/20 text-[var(--spc-view-success)]'
                  : 'bg-transparent text-muted hover:text-ink'
              }`}
            >
              <CheckCircle2 size={12} /> Approved ({approvedCount})
            </button>
          </div>

          <div className="min-w-0 w-full sm:w-auto sm:min-w-[min(100%,200px)] sm:max-w-[260px]">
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
              className="crm-saas-input min-h-[34px] px-2.5 py-1.5 rounded-lg border border-solid border-line bg-canvas text-ink text-[13px] sm:text-[12.5px] font-semibold w-full sm:w-auto sm:max-w-[240px] cursor-pointer outline-none focus:border-accent tabular-nums"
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
          className={`mb-2 px-3.5 py-2.5 rounded-lg border border-solid flex items-center justify-between gap-2 text-[13px] font-bold ${
            bulkBanner.type === 'success'
              ? 'bg-emerald-500/14 border-emerald-500/40 text-[var(--spc-view-success)]'
              : 'bg-amber-500/14 border-amber-500/45 text-[var(--spc-view-warning)]'
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 size={16} />
            {bulkBanner.text}
          </span>
          <button
            type="button"
            onClick={() => setBulkBanner(null)}
            className="bg-transparent border-0 text-inherit cursor-pointer p-0 inline-flex"
            aria-label="Dismiss notification"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Table Container */}
      <PartyTable id="Party/StageDataTable-1" scope={stageId} key={stageId} widths={{ ...(isS07BulkEnabled ? { select: 42 } : {}), code: 136, company: 142, firm: 190, tier: 110, contact: 165, meta: 180, status: 132, actions: 136 }} view={tableView}>
        {grid => <table data-column-resize-managed="true" className="w-full border-collapse text-left text-[13.5px]" style={{ minWidth: grid.minWidth }}>
          {grid.columns}
          <thead className="sticky top-0 z-10 bg-[var(--table-header-bg)]">
            <tr className="border-b border-solid border-line text-[var(--table-header-text)]">
              {isS07BulkEnabled && (
                <th className="sticky top-0 z-10 bg-[var(--table-header-bg)] py-3 px-2.5 text-center">
                  <input
                    type="checkbox"
                    checked={isAllS07PageSelected}
                    onChange={handleToggleS07PageAll}
                    title="Select all parties on this page"
                    aria-label="Select all parties on this page"
                    className="border border-solid border-line-strong cursor-pointer w-[15px] h-[15px]"
                  />
                  {grid.handle('select')}
                </th>
              )}
              <th className="sticky top-0 z-10 bg-[var(--table-header-bg)] py-3 px-3.5 font-bold">Universal Code{grid.handle('code')}</th>
              <th className="sticky top-0 z-10 bg-[var(--table-header-bg)] py-3 px-3.5 font-bold">Our Company{grid.handle('company')}</th>
              <th className="sticky top-0 z-10 bg-[var(--table-header-bg)] py-3 px-3.5 font-bold">Firm &amp; Legal Name{grid.handle('firm')}</th>
              <th className="sticky top-0 z-10 bg-[var(--table-header-bg)] py-3 px-3.5 font-bold">Channel Tier{grid.handle('tier')}</th>
              <th className="sticky top-0 z-10 bg-[var(--table-header-bg)] py-3 px-3.5 font-bold">Contact &amp; Location{grid.handle('contact')}</th>
              <th className="sticky top-0 z-10 bg-[var(--table-header-bg)] py-3 px-3.5 font-bold">{meta.col5Title}{grid.handle('meta')}</th>
              <th className="sticky top-0 z-10 bg-[var(--table-header-bg)] py-3 px-3.5 font-bold">Stage Status{grid.handle('status')}</th>
              <th className="sticky top-0 z-10 bg-[var(--table-header-bg)] py-3 px-2.5 font-bold text-center">Actions{grid.handle('actions')}</th>
            </tr>
          </thead>
          <tbody>
            {displayedParties.length === 0 ? (
              <tr>
                <td colSpan={isS07BulkEnabled ? 9 : 8} className="py-10 px-4 text-center">
                  <div className="text-ink font-bold text-[15.5px] mb-1">
                    No channel partners found.
                  </div>
                  <p className="text-muted text-[13px] m-0">
                    {searchTerm ? `No records match search term "${searchTerm}".` : 'No channel partner records currently match this filter criteria.'}
                  </p>
                  {hasAnyActiveFilter && (
                    <button
                      type="button"
                      onClick={handleClearAllFilters}
                      className="mt-3 px-3.5 py-1.5 bg-blue-500/15 hover:bg-blue-500/25 border border-solid border-blue-500 rounded-md text-[var(--spc-view-info)] font-semibold text-xs cursor-pointer transition"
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

                // Tier badge colors with high-contrast translucent styling for all themes
                const tierClasses = {
                  'Distributor': 'bg-violet-500/15 text-[var(--spc-view-violet)] border-violet-500/40',
                  'Dealer': 'bg-blue-500/15 text-[var(--spc-view-info)] border-blue-500/40',
                  'Sub-Dealer': 'bg-teal-500/15 text-teal-500 border-teal-500/40'
                };
                const tierClass = tierClasses[party.party_type] || tierClasses['Dealer'];

                return (
                  <tr
                    key={party.id}
                    className={`border-b border-solid border-line border-l-[3px] transition-colors ${
                      isBulkChecked
                        ? 'bg-violet-600/8 border-l-violet-600'
                        : isSelected
                        ? 'bg-emerald-500/8 border-l-emerald-500'
                        : 'bg-transparent border-l-transparent hover:bg-raised/60'
                    }`}
                  >
                    {isS07BulkEnabled && (
                      <td className="py-3 px-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={isBulkChecked}
                          onChange={() => handleToggleS07Row(party.id)}
                          aria-label={`Select ${party.firm_name}`}
                          className="border border-solid border-line-strong cursor-pointer w-[15px] h-[15px]"
                        />
                      </td>
                    )}
                    {/* Universal Code */}
                    <td className="py-3 px-3.5 font-bold text-[var(--spc-view-info)] tabular-nums">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <MobileCopyId
                          value={party.party_universal_code || `PRT-${party.id?.slice(0, 6)}`}
                          className="md:hidden text-[var(--spc-view-info)]"
                        />
                        <span className="hidden md:inline font-mono">{party.party_universal_code || `PRT-${party.id?.slice(0, 6)}`}</span>
                        {party.source_lead_id && (
                          <span className="text-[12px] md:text-[11px] px-1.5 py-0.5 rounded bg-sky-500/20 text-[var(--spc-view-info)] font-bold" title="Transferred from Lead Stage 07">
                            S00
                          </span>
                        )}
                        {(party.external_sap_code || party.meta?.external_sap_code) && (
                          <span className="text-[12px] md:text-[10.5px] px-1.5 py-px rounded bg-indigo-500/15 text-indigo-500 font-bold border border-solid border-indigo-500/30 font-mono" title="Tenant Software / Custom ERP ID">
                            ERP: {party.external_sap_code || party.meta?.external_sap_code}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Our Company */}
                    <td className="py-3 px-3.5">
                      <span className={`text-[11.5px] font-extrabold px-2 py-0.5 rounded-[5px] border border-solid ${
                        (party.our_company === 'NSTL' || party.our_company === 'NSTLP')
                          ? 'bg-pink-500/15 text-pink-500 border-pink-500/35'
                          : 'bg-amber-500/15 text-[var(--spc-view-warning)] border-amber-500/35'
                      }`}>
                        {(party.our_company === 'NSTL' || party.our_company === 'NSTLP') ? 'NSTLP' : (party.our_company || 'NSMLR')}
                      </span>
                    </td>

                    {/* Firm Name */}
                    <td className="py-3 px-3.5">
                      <div className="font-bold text-ink">
                        {party.firm_name}
                      </div>
                      <div className="text-xs text-muted">
                        {party.legal_name && party.legal_name !== party.firm_name ? party.legal_name : (party.contact_person_name_1 || party.owner_name || 'Sole Entity')}
                      </div>
                    </td>

                    {/* Tier */}
                    <td className="py-3 px-3.5">
                      <span className={`text-[11.5px] font-extrabold px-2 py-0.5 rounded-[5px] border border-solid ${tierClass}`}>
                        {party.party_type}
                      </span>
                    </td>

                    {/* Contact & Location */}
                    <td className="py-3 px-3.5">
                      {(() => {
                        const contactEntries = buildPartyContactEntries(party);
                        if (contactEntries.length === 0) {
                          return <div className="text-xs text-muted">-</div>;
                        }
                        return (
                          <div className="flex flex-col gap-1">
                            {contactEntries.map(entry => (
                              <div key={entry.tag} className="text-[11.5px] text-muted flex items-center gap-1 flex-wrap leading-snug tabular-nums">
                                <span
                                  style={{ background: `${entry.color}20`, color: entry.color, borderColor: `${entry.color}40` }}
                                  className="text-[10px] font-extrabold px-1 py-0.5 rounded border border-solid shrink-0 leading-none"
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
                      <div className="text-[11.5px] text-muted flex items-center gap-1 mt-1">
                        <MapPin size={11} className="text-sky-400 shrink-0" />
                        <span>{party.district_name || 'District'}{party.state_name ? `, ${party.state_name}` : ''}</span>
                      </div>
                    </td>

                    {/* Stage Details (Column 5) */}
                    <td className="py-3 px-3.5">
                      {renderStageCol5(party, approvals)}
                    </td>

                    {/* Stage Status & Last Emp / Timestamp */}
                    <td className="py-3 px-3.5">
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

                          const statusBadgeClass = isLive
                            ? 'bg-emerald-500/20 text-[var(--spc-view-success)] border-0'
                            : isHold
                            ? 'bg-amber-600/18 text-[var(--spc-view-warning)] border-0'
                            : isLost
                            ? 'bg-red-600/18 text-[var(--spc-view-danger)] border-0'
                            : isBanned
                            ? 'bg-slate-900/25 text-[var(--spc-view-danger)] border-0'
                            : isPartial
                            ? 'bg-amber-500/20 text-[var(--spc-view-warning)] border border-solid border-amber-500'
                            : isDraft
                            ? 'bg-slate-500/18 text-muted border border-dashed border-slate-500'
                            : 'bg-amber-500/20 text-[var(--spc-view-warning)] border-0';

                          return (
                            <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[5px] text-[11.5px] font-extrabold ${statusBadgeClass}`}>
                              {isLive ? <CheckCircle2 size={12} /> : isPartial ? <AlertTriangle size={12} /> : isDraft ? <FileText size={12} /> : <Clock size={12} />}
                              {isConfirmed ? `✓ ${actStatus}` : isPartial ? `⚡ Partial ${actStatus}` : isDraft ? `📝 Draft ${actStatus}` : '⏳ Pending Activation'}
                            </span>
                          );
                        }

                        if (isDraft) {
                          return (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[5px] text-[11.5px] font-extrabold bg-slate-500/18 text-muted border border-dashed border-slate-500">
                              <FileText size={12} /> 📝 Draft Saved
                            </span>
                          );
                        }

                        if (isPartial) {
                          return (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[5px] text-[11.5px] font-extrabold bg-amber-500/20 text-[var(--spc-view-warning)] border border-solid border-amber-500">
                              <AlertTriangle size={12} /> ⚡ Partial
                            </span>
                          );
                        }

                        return (
                          <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[5px] text-[11.5px] font-extrabold ${
                            isConfirmed
                              ? 'bg-emerald-500/20 text-[var(--spc-view-success)]'
                              : 'bg-slate-500/12 text-muted'
                          }`}>
                            {isConfirmed ? <CheckCircle2 size={12} /> : <Clock size={12} />}
                            {isConfirmed ? '✓ Approved' : '⏳ Pending'}
                          </span>
                        );
                      })()}

                      {/* Last Employee & Timestamp for this stage */}
                      {party.stage_audit?.[stageId] ? (
                        <div className="text-[11px] text-muted mt-1 flex flex-col gap-0.5 tabular-nums">
                          <div>
                            by <strong className="text-ink">{party.stage_audit[stageId].emp_name}</strong>
                          </div>
                          <div className="text-[10.5px] text-[var(--spc-view-info)] font-mono">
                            {party.stage_audit[stageId].timestamp}
                          </div>
                        </div>
                      ) : party.last_activity ? (
                        <div className="text-[11px] text-muted mt-1 tabular-nums">
                          Updated: {party.last_activity.timestamp}
                        </div>
                      ) : null}
                    </td>

                    {/* Compact Icon Action Buttons */}
                    <td className="py-2 px-2.5 text-center w-[90px]">
                      <div className="inline-flex items-center gap-1.5 justify-center">
                        <button
                          type="button"
                          title={isApproved ? `Edit / View ${party.firm_name}` : `Configure Stage for ${party.firm_name}`}
                          onClick={() => onSelectParty(party)}
                          style={isApproved
                            ? { background: meta.badgeBg, borderColor: meta.badgeColor, color: stageText }
                            : { background: stageFill, color: '#ffffff', boxShadow: `0 2px 6px ${meta.badgeBg}` }
                          }
                          className={`w-8 h-8 rounded-[7px] inline-flex items-center justify-center cursor-pointer transition ${
                            isApproved ? 'border border-solid' : 'border-0 hover:opacity-90'
                          }`}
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
                            className="w-8 h-8 rounded-[7px] bg-red-500/12 border border-solid border-red-500/35 text-red-500 hover:bg-red-500 hover:text-white inline-flex items-center justify-center cursor-pointer transition"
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
        </table>}
      </PartyTable>

      {/* Floating Bulk Action Bar for S07 */}
      {isS07BulkEnabled && selectedS07Parties.length > 0 && (
        <div className="sticky bottom-4 z-40 mx-auto mt-3 mb-1 max-w-[760px] bg-slate-900/95 backdrop-blur-md border-[1.5px] border-solid border-violet-600 rounded-xl px-4 py-2.5 shadow-2xl flex items-center justify-between flex-wrap gap-2 text-white">
          <div className="flex items-center gap-2 font-bold text-[13.5px] flex-wrap">
            <span className="px-2 py-0.5 bg-violet-600 rounded-md text-xs tabular-nums">
              {selectedS07Parties.length}
            </span>
            <span>Parties Selected</span>
            {displayedParties.length > selectedS07Parties.length && (
              <button
                type="button"
                onClick={() => setSelectedS07Ids(displayedParties.map(p => p.id))}
                className="bg-sky-400/15 hover:bg-sky-400/25 border border-solid border-sky-400/40 text-sky-300 rounded-md px-2 py-1 text-xs font-bold cursor-pointer tabular-nums transition"
              >
                Select All Filtered ({displayedParties.length})
              </button>
            )}
          </div>

          <div className="flex gap-1.5 items-center flex-wrap">
            <button
              type="button"
              onClick={() => openS07BulkModal('ASSIGN')}
              className="border-0 px-3.5 py-1.5 bg-violet-600 hover:bg-violet-500 text-white rounded-md font-bold text-xs cursor-pointer inline-flex items-center gap-1.5 transition"
            >
              <UserPlus size={13} /> Bulk Assign
            </button>
            <button
              type="button"
              onClick={() => openS07BulkModal('TRANSFER')}
              className="border-0 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-md font-bold text-xs cursor-pointer inline-flex items-center gap-1.5 transition"
            >
              <ArrowRightLeft size={13} /> Bulk Transfer
            </button>
            <button
              type="button"
              onClick={() => setSelectedS07Ids([])}
              className="px-2.5 py-1.5 bg-transparent hover:bg-white/10 border border-solid border-white/20 text-slate-300 rounded-md text-xs cursor-pointer transition"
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
        className="rounded-b-[10px]"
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
