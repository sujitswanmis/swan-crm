'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { X, User, Phone, Mail, Building, MapPin, Shield, Key, Eye, EyeOff, Save, Loader2, CheckCircle2, AlertCircle, Users, FileText, Globe, Plus, Star } from 'lucide-react';
import SearchableEmployeeSelect from '@/components/common/SearchableEmployeeSelect';
import { getReportingEmail, getReportingFields } from '@/utils/reportingHierarchy';
import { DEFAULT_DEPARTMENTS, DESIGNATIONS, WORK_LOCATION_TYPES, EMP_STATUS_OPTIONS } from '../utils/userManagementUtils';
import { ROLE_PRESETS } from '../utils/rolePresets';
import { getTenantBranches, resolveKnownTenant } from '@/app/actions/tenantBranches';
import AttendanceWorkingMode from '@/components/Attendance/AttendanceWorkingMode';
import { resolveSite } from '@/utils/attendanceGeofence';
import { getTenantAttendancePolicy } from '@/app/actions/attendance';
import { getAllTenantsWithSubscriptions } from '@/app/actions/saasSubscription';
import { getTeamMembers } from '@/app/actions/team';
import { resolveCompanyTokenForBranch, matchesCompanyToken, formatBranchStandard, formatBranchTooltip } from '@/utils/branchAccess';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import { searchLocationMasterGlobal } from '@/app/actions/centralLocationMaster';
import { getSalesTargetLocations } from '@/app/actions/salesTargetLocations';

const TERRITORY_WORK_LOCATION_TYPES = new Set([
  'Sales Territory',
  'Field-Based',
  'Regional',
  'Territorial'
]);

const TERRITORY_LEVEL_PILLS = [
  { id: 'ALL', label: 'All' },
  { id: 'STATE', label: 'State' },
  { id: 'DISTRICT', label: 'District' },
  { id: 'SUBDISTRICT', label: 'Tehsil' },
  { id: 'SETTLEMENT', label: 'City / Village' },
  { id: 'PINCODE', label: 'PIN Code' },
  { id: 'TERRITORY', label: 'Territory' }
];

const TERRITORY_LEVEL_META = {
  STATE: { label: 'State', badge: 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border-indigo-500/25' },
  DISTRICT: { label: 'District', badge: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25' },
  SUBDISTRICT: { label: 'Tehsil', badge: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25' },
  SETTLEMENT: { label: 'City', badge: 'bg-teal-500/12 text-teal-700 dark:text-teal-300 border-teal-500/25' },
  PINCODE: { label: 'PIN', badge: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25' },
  TERRITORY: { label: 'Territory', badge: 'bg-purple-500/12 text-purple-700 dark:text-purple-300 border-purple-500/25' }
};

function TerritoryLocationPicker({ chips = [], onChange, tenantId = '' }) {
  const [level, setLevel] = useState('ALL');
  const [searchText, setSearchText] = useState('');
  const [results, setResults] = useState([]);
  const [salesLocations, setSalesLocations] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadedTenant, setLoadedTenant] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    const cleanTenant = String(tenantId || '').trim();
    if (!cleanTenant || loadedTenant === cleanTenant) return;
    let active = true;
    getSalesTargetLocations({ tenantId: cleanTenant, branchCode: 'All' })
      .then(res => {
        if (!active) return;
        const rows = Array.isArray(res?.locations) ? res.locations : [];
        setSalesLocations(rows.map(loc => ({
          key: `territory:${loc.id}`,
          level: 'TERRITORY',
          id: loc.id,
          label: loc.location_name || '',
          sublabel: [loc.location_code, loc.district_name, loc.state_name].filter(Boolean).join(' · ') || 'Sales Target Territory',
          state: loc.state_name || '',
          district: loc.district_name || '',
          code: loc.location_code || '',
          pinCode: Array.isArray(loc.pin_codes) ? (loc.pin_codes[0] || '') : ''
        })));
        setLoadedTenant(cleanTenant);
      })
      .catch(() => {
        if (active) setSalesLocations([]);
      });
    return () => { active = false; };
  }, [tenantId, loadedTenant]);

  useEffect(() => {
    if (!dropdownOpen) return;
    let active = true;
    const q = searchText.trim();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const lowerQ = q.toLowerCase();
        const territoryMatches = (level === 'ALL' || level === 'TERRITORY')
          ? salesLocations.filter(loc => {
              if (!lowerQ) return true;
              return (
                loc.label.toLowerCase().includes(lowerQ) ||
                loc.sublabel.toLowerCase().includes(lowerQ) ||
                loc.code.toLowerCase().includes(lowerQ) ||
                loc.district.toLowerCase().includes(lowerQ) ||
                loc.state.toLowerCase().includes(lowerQ)
              );
            }).slice(0, 15)
          : [];

        const centralMatches = level === 'TERRITORY'
          ? []
          : await searchLocationMasterGlobal(q, { level, limit: 15 });

        if (!active) return;
        const merged = [...territoryMatches, ...(Array.isArray(centralMatches) ? centralMatches : [])];
        setResults(merged);
      } catch (_) {
        if (active) setResults([]);
      } finally {
        if (active) setLoading(false);
      }
    }, 220);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [searchText, level, dropdownOpen, salesLocations]);

  useEffect(() => {
    if (!dropdownOpen) return;
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [dropdownOpen]);

  const selectedKeySet = useMemo(() => new Set((chips || []).map(c => c.key)), [chips]);

  const overlapNote = useMemo(() => {
    const selectedStates = new Set(
      (chips || []).filter(c => c.level === 'STATE' && c.state).map(c => c.state.toLowerCase())
    );
    if (selectedStates.size === 0) return '';
    const covered = (chips || []).filter(
      c => c.level !== 'STATE' && c.state && selectedStates.has(c.state.toLowerCase())
    );
    if (covered.length === 0) return '';
    const firstState = covered[0].state;
    return `Whole ${firstState} already covers ${covered.length} selected sub-location${covered.length > 1 ? 's' : ''}.`;
  }, [chips]);

  const handleToggleChip = (item) => {
    if (!item?.key) return;
    if (selectedKeySet.has(item.key)) {
      onChange((chips || []).filter(c => c.key !== item.key));
    } else {
      onChange([...(chips || []), item]);
    }
  };

  return (
    <div ref={containerRef} className="col-span-full rounded-xl border border-solid border-line bg-raised/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <label className="text-[0.78rem] font-semibold text-ink m-0 flex items-center gap-1.5">
          <MapPin size={13} className="text-accent" />
          Assigned Locations / Territories (Location Master)
        </label>
        <span className="text-[0.7rem] text-muted tabular-nums">
          {(chips || []).length} selected
        </span>
      </div>

      {/* Selected Territory Chips */}
      {Array.isArray(chips) && chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2 p-2 rounded-lg border border-solid border-line bg-surface">
          {chips.map(chip => {
            const meta = TERRITORY_LEVEL_META[chip.level] || TERRITORY_LEVEL_META.TERRITORY;
            return (
              <span
                key={chip.key}
                title={[chip.label, chip.sublabel].filter(Boolean).join(' — ')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.73rem] font-semibold border border-solid max-w-full ${meta.badge}`}
              >
                <span className="text-[0.62rem] font-bold uppercase tracking-wide opacity-80">
                  {meta.label} ·
                </span>
                <span className="truncate">{chip.label}</span>
                <button
                  type="button"
                  onClick={() => onChange(chips.filter(c => c.key !== chip.key))}
                  aria-label={`Remove ${chip.label}`}
                  className="bg-transparent border-0 p-0 cursor-pointer text-current inline-flex items-center opacity-75 hover:opacity-100"
                >
                  <X size={12} />
                </button>
              </span>
            );
          })}
        </div>
      )}

      {overlapNote && (
        <div className="mb-2 px-2.5 py-1.5 rounded-lg border border-solid border-amber-500/30 bg-amber-500/10 text-[0.72rem] text-amber-700 dark:text-amber-300">
          {overlapNote}
        </div>
      )}

      {/* Level Filter Pills */}
      <div className="flex flex-wrap gap-1 mb-2">
        {TERRITORY_LEVEL_PILLS.map(pill => {
          const isActive = level === pill.id;
          return (
            <button
              key={pill.id}
              type="button"
              onClick={() => {
                setLevel(pill.id);
                setDropdownOpen(true);
              }}
              className={`px-2 py-0.5 rounded-full border border-solid text-[0.7rem] font-semibold cursor-pointer transition-colors ${
                isActive
                  ? 'border-accent bg-accent text-white'
                  : 'border-line bg-surface text-muted hover:text-ink hover:border-accent/50'
              }`}
            >
              {pill.label}
            </button>
          );
        })}
      </div>

      {/* Global Search Input */}
      <div className="relative">
        <input
          type="text"
          value={searchText}
          onFocus={() => setDropdownOpen(true)}
          onChange={e => {
            setSearchText(e.target.value);
            setDropdownOpen(true);
          }}
          placeholder="Search state, district, tehsil, city, PIN or territory (e.g. Ludhiana, 141001)..."
          className="crm-saas-input border border-solid border-line-strong w-full py-2 px-3 text-[0.83rem] bg-surface text-ink box-border"
        />

        {dropdownOpen && (
          <div className="absolute left-0 right-0 top-full mt-1 z-[110040] max-h-[240px] overflow-y-auto rounded-xl border border-solid border-line bg-surface shadow-2xl p-1.5">
            {loading ? (
              <div className="px-3 py-4 text-center text-[0.78rem] text-muted flex items-center justify-center gap-2">
                <Loader2 size={14} className="animate-spin" /> Searching Location Master…
              </div>
            ) : results.length === 0 ? (
              <div className="px-3 py-4 text-center text-[0.78rem] text-muted">
                {searchText.trim().length < 2 && level !== 'STATE' && level !== 'TERRITORY'
                  ? 'Type at least 2 characters (e.g. Ludhiana, Punjab, 141001)...'
                  : 'No matching locations found.'}
              </div>
            ) : (
              results.map(item => {
                const isSelected = selectedKeySet.has(item.key);
                const meta = TERRITORY_LEVEL_META[item.level] || TERRITORY_LEVEL_META.TERRITORY;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => handleToggleChip(item)}
                    className={`w-full text-left flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-solid cursor-pointer mb-0.5 transition-colors ${
                      isSelected
                        ? 'border-accent/40 bg-accent/10'
                        : 'border-transparent bg-transparent hover:bg-canvas'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className={`shrink-0 px-1.5 py-0 rounded text-[0.62rem] font-bold uppercase border border-solid ${meta.badge}`}>
                          {meta.label}
                        </span>
                        <span className="text-[0.82rem] font-semibold text-ink truncate">
                          {item.label}
                        </span>
                      </div>
                      {item.sublabel && (
                        <div className="text-[0.7rem] text-muted truncate mt-0.5">
                          {item.sublabel}
                        </div>
                      )}
                    </div>
                    {isSelected && <CheckCircle2 size={15} className="text-accent shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      <div className="text-[0.69rem] text-muted mt-1.5 leading-snug">
        Direct type any State, District, Tehsil, City/Village, PIN code or Sales Territory. Territory chips auto-sync with <strong>Sales Targets &amp; Locations</strong>.
      </div>
    </div>
  );
}

function getTenantPlaceholderEmail(tenantInfo) {
  const name = String(tenantInfo?.companyName || '').toLowerCase();
  if (name.includes('new swan')) return 'e.g. name@newswangroup.com';
  return 'e.g. name@company.com';
}

function resolveInitialBranchArrays(user, initCompany) {
  const ma = user?.module_access || {};
  const rawScope = String(ma.assigned_branch_scope || '').trim().toUpperCase();
  const rawBranches = Array.isArray(ma.assigned_branches) ? ma.assigned_branches.map(b => String(b || '').trim()).filter(Boolean) : [];
  const rawNames = Array.isArray(ma.assigned_branch_names) ? ma.assigned_branch_names.map(b => String(b || '').trim()).filter(Boolean) : [];
  const rawCodes = Array.isArray(ma.assigned_branch_codes) ? ma.assigned_branch_codes.map(b => String(b || '').trim()).filter(Boolean) : [];

  if (rawScope === 'ALL' || rawBranches.some(b => b.toUpperCase() === 'ALL')) {
    return {
      assigned_branch_scope: 'ALL',
      assigned_branches: ['ALL'],
      assigned_branch_names: ['All Branches'],
      assigned_branch_codes: ['ALL']
    };
  }

  const branchName = user?.branch_name || ma.branch_name || '';
  const names = rawNames.length > 0 ? rawNames : (branchName ? [branchName] : []);
  const branches = rawBranches.length > 0 ? rawBranches : (initCompany ? [initCompany] : []);

  return {
    assigned_branch_scope: (names.length > 1 || branches.length > 1 || rawScope === 'MULTI') ? 'MULTI' : 'SINGLE',
    assigned_branches: branches,
    assigned_branch_names: names,
    assigned_branch_codes: rawCodes
  };
}

function buildInitialFormData(user, departments, tenantId, currentUserCompany) {
  const initTenantId = user?.tenant_id || user?.module_access?._tenantId || tenantId || '';
  const initCompany = user?.company || currentUserCompany || '';
  if (user) {
    const uVehicle = user.vehicle_type || user.module_access?.vehicle_type || 'BIKE';
    const uRate = user.conveyance_rate_per_km ?? user.module_access?.conveyance_rate_per_km ?? (uVehicle === 'NONE' ? 0 : 4.50);
    const branchArrays = resolveInitialBranchArrays(user, initCompany);
    return {
      tenant_id: initTenantId,
      emp_id: user.emp_id || '',
      emp_status: user.emp_status || (user.module_access?.emp_status) || 'Active',
      emp_name: user.emp_name || '',
      emp_department: user.emp_department || '',
      emp_sub_department: user.emp_sub_department || (user.module_access?.emp_sub_department) || '',
      emp_designation: user.emp_designation || '',
      role: user.role || 'agent',
      role_template_id: user.module_access?.role_template_id || '',
      role_preset_key: user.module_access?.role_preset_key || (user.module_access?.is_custom_access === true ? '' : (user.role?.toLowerCase() === 'admin' ? 'admin' : (user.role?.toLowerCase() === 'crm' ? 'crm' : (user.role?.toLowerCase() === 'telecaller' ? 'telecaller' : '')))),
      company: initCompany,
      branch_name: user.branch_name || (user.module_access?.branch_name) || '',
      ...branchArrays,
      work_location_type: user.work_location_type || (user.module_access?.work_location_type) || 'Headquarters',
      attendance_working_mode: user.attendance_working_mode || '',
      work_location_branch_code: user.work_location_branch_code || '',
      work_location_name: user.work_location_name || (user.module_access?.work_location_name) || '',
      assigned_territory_locations: Array.isArray(user.assigned_territory_locations)
        ? user.assigned_territory_locations
        : (Array.isArray(user.module_access?.assigned_territory_locations) ? user.module_access.assigned_territory_locations : []),
      assigned_shift: user.assigned_shift || (user.module_access?.assigned_shift) || '',
      salary_amount: (user.salary_amount !== null && user.salary_amount !== undefined) ? user.salary_amount : ((user.module_access && user.module_access.salary_amount !== undefined) ? user.module_access.salary_amount : ''),
      emp_mobile: user.emp_mobile || '',
      emp_alt_mobile: user.emp_alt_mobile || (user.module_access?.emp_alt_mobile) || '',
      email: user.email || '',
      password: '',
      tracking_policy: user.tracking_policy || user.module_access?.tracking_policy || 'PUNCH_ONLY',
      vehicle_type: uVehicle,
      conveyance_rate_per_km: uRate,
      ...getReportingFields(user),
      can_self_reset_password: user.can_self_reset_password === true || (user.module_access?.can_self_reset_password === true)
    };
  }
  return {
    tenant_id: initTenantId,
    emp_id: '',
    emp_status: 'Active',
    emp_name: '',
    emp_department: departments[0] || 'Sales',
    emp_sub_department: '',
    emp_designation: 'Sales Executive',
    role: 'agent',
    role_template_id: '',
    company: currentUserCompany || '',
    branch_name: '',
    assigned_branch_scope: 'SINGLE',
    assigned_branches: [],
    assigned_branch_names: [],
    assigned_branch_codes: [],
    work_location_type: 'Headquarters',
    work_location_name: '',
    assigned_territory_locations: [],
    assigned_shift: '',
    salary_amount: '',
    emp_mobile: '',
    emp_alt_mobile: '',
    email: '',
    password: '',
    tracking_policy: 'PUNCH_ONLY',
    vehicle_type: 'BIKE',
    conveyance_rate_per_km: 4.50,
    primary_reporting_person: '',
    secondary_reporting_person: '',
    hod_person: '',
    can_self_reset_password: true
  };
}

function buildBranchChipList(formData, availableBranches = [], tenantCompanyName = '') {
  if (formData.assigned_branch_scope === 'ALL' || (formData.assigned_branches || []).includes('ALL')) {
    return [];
  }
  const names = Array.isArray(formData.assigned_branch_names) ? formData.assigned_branch_names : [];
  const tokens = Array.isArray(formData.assigned_branches) ? formData.assigned_branches : [];
  const chips = [];
  const seenKeys = new Set();

  const pushMatched = (matched, fallbackLabel = '') => {
    if (matched) {
      const key = String(matched.branch_code || matched.branch_name).toLowerCase();
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      chips.push({
        key,
        branchName: matched.branch_name,
        branchCode: matched.branch_code || '',
        customCode: matched.custom_code || '',
        companyToken: resolveCompanyTokenForBranch(matched, tenantCompanyName),
        locationType: matched.location_type || ''
      });
    } else if (fallbackLabel) {
      const clean = String(fallbackLabel).trim();
      const key = clean.toLowerCase();
      if (!clean || seenKeys.has(key)) return;
      seenKeys.add(key);
      chips.push({
        key,
        branchName: clean,
        branchCode: '',
        customCode: '',
        companyToken: clean,
        locationType: ''
      });
    }
  };

  for (const name of names) {
    const matched = availableBranches.find(b => b.branch_name.toLowerCase() === String(name).trim().toLowerCase());
    pushMatched(matched, name);
  }
  for (const tok of tokens) {
    const cleanTok = String(tok || '').trim();
    if (!cleanTok || (tenantCompanyName && cleanTok.toLowerCase() === tenantCompanyName.toLowerCase() && names.length > 0)) continue;
    const matched = availableBranches.find(
      b => String(b.custom_code || '').trim().toLowerCase() === cleanTok.toLowerCase() ||
           String(b.branch_name || '').trim().toLowerCase() === cleanTok.toLowerCase() ||
           String(b.branch_code || '').trim().toLowerCase() === cleanTok.toLowerCase()
    );
    if (matched) {
      pushMatched(matched);
    } else if (names.length === 0) {
      pushMatched(null, cleanTok);
    }
  }
  if (chips.length === 0 && formData.branch_name) {
    const matched = availableBranches.find(b => b.branch_name === formData.branch_name);
    pushMatched(matched, formData.branch_name);
  }
  return chips;
}

function mergeChipsIntoFormState(prev, nextChips, tenantCompanyName = '') {
  if (!Array.isArray(nextChips) || nextChips.length === 0) {
    const resetLoc = prev.work_location_name === prev.branch_name;
    return {
      ...prev,
      branch_name: '',
      assigned_branch_scope: 'SINGLE',
      assigned_branches: [],
      assigned_branch_names: [],
      assigned_branch_codes: [],
      company: tenantCompanyName || prev.company || '',
      ...(resetLoc && !prev.work_location_branch_code ? { work_location_name: '' } : {})
    };
  }

  const primary = nextChips[0];
  const names = nextChips.map(c => c.branchName).filter(Boolean);
  const tokens = Array.from(new Set(nextChips.map(c => c.companyToken).filter(Boolean)));
  const codes = Array.from(new Set(nextChips.map(c => c.branchCode).filter(Boolean)));
  const shouldSyncLoc = !prev.work_location_name || prev.work_location_name === prev.branch_name || prev.work_location_name === 'All Branches';

  return {
    ...prev,
    branch_name: primary.branchName,
    assigned_branch_scope: nextChips.length > 1 ? 'MULTI' : 'SINGLE',
    assigned_branches: tokens,
    assigned_branch_names: names,
    assigned_branch_codes: codes,
    company: primary.companyToken || tenantCompanyName || prev.company || '',
    ...(primary.locationType ? { work_location_type: primary.locationType } : {}),
    ...(shouldSyncLoc && !prev.work_location_branch_code ? { work_location_name: primary.branchName } : {})
  };
}

function commitPendingCustomBranch(baseData, customDraft, availableBranches = [], tenantCompanyName = '') {
  const clean = String(customDraft || '').trim();
  if (!clean) return baseData;
  const matched = availableBranches.find(
    b => String(b.custom_code || '').trim().toLowerCase() === clean.toLowerCase() ||
         String(b.branch_name || '').trim().toLowerCase() === clean.toLowerCase() ||
         String(b.branch_code || '').trim().toLowerCase() === clean.toLowerCase()
  );
  const existingChips = buildBranchChipList(baseData, availableBranches, tenantCompanyName);
  const newChip = matched
    ? {
        key: String(matched.branch_code || matched.branch_name).toLowerCase(),
        branchName: matched.branch_name,
        branchCode: matched.branch_code || '',
        customCode: matched.custom_code || '',
        companyToken: resolveCompanyTokenForBranch(matched, tenantCompanyName),
        locationType: matched.location_type || ''
      }
    : {
        key: clean.toLowerCase(),
        branchName: clean,
        branchCode: '',
        customCode: '',
        companyToken: clean,
        locationType: ''
      };
  if (existingChips.some(c => c.key === newChip.key)) return baseData;
  return mergeChipsIntoFormState(baseData, [...existingChips, newChip], tenantCompanyName);
}

export default function AddEditUserModal({
  isOpen,
  onClose,
  onSave,
  onSaveDraft = () => {},
  user = null, // if null -> Add Mode, if object -> Edit Mode
  departments = DEFAULT_DEPARTMENTS,
  allEmployees = [],
  roleTemplates = [],
  currentUserCompany = '',
  tenantId = null,
  isMasterAdmin = false,
  branchAccess = null,
  saving = false
}) {
  const isEdit = Boolean(user);
  const [activeStep, setActiveStep] = useState('personal'); // 'personal' | 'job' | 'reporting' | 'auth'
  const prevOpenRef = useRef(false);
  const prevUserIdRef = useRef(null);
  const [availableTenants, setAvailableTenants] = useState([]);
  const [resolvedTenant, setResolvedTenant] = useState({ tenantId: tenantId || '', tenantCode: '', companyName: currentUserCompany || '' });
  const [availableBranches, setAvailableBranches] = useState([]);
  const canGrantAllBranches = Boolean(isMasterAdmin || !branchAccess || branchAccess.isAllBranches);
  const scopedAvailableBranches = useMemo(() => {
    if (canGrantAllBranches || !Array.isArray(availableBranches)) return availableBranches;
    const allowedTokens = branchAccess?.allowedCompanies || [];
    const allowedNames = (branchAccess?.allowedBranchNames || []).map(n => n.toLowerCase());
    const allowedCodes = (branchAccess?.allowedBranchCodes || []).map(c => c.toLowerCase());
    if (allowedTokens.length === 0 && allowedNames.length === 0 && allowedCodes.length === 0) return availableBranches;
    return availableBranches.filter((b) => {
      const bName = String(b?.branch_name || b?.name || '').trim().toLowerCase();
      const bCode = String(b?.branch_code || '').trim().toLowerCase();
      const bCustom = String(b?.custom_code || '').trim();
      if (bCustom && matchesCompanyToken(bCustom, allowedTokens)) return true;
      if (bName && (allowedNames.includes(bName) || matchesCompanyToken(bName, allowedTokens))) return true;
      if (bCode && (allowedCodes.includes(bCode) || matchesCompanyToken(bCode, allowedTokens))) return true;
      return false;
    });
  }, [availableBranches, canGrantAllBranches, branchAccess]);
  const [availableShifts, setAvailableShifts] = useState([]);
  const [tenantEmployeesByTenant, setTenantEmployeesByTenant] = useState({});
  const [customBranchNameInput, setCustomBranchNameInput] = useState(false);
  const [customBranchDraft, setCustomBranchDraft] = useState('');
  const [customLocationInput, setCustomLocationInput] = useState(false);
  const [customDesignationInput, setCustomDesignationInput] = useState(() => {
    const curDesig = user?.emp_designation || '';
    return Boolean(curDesig && !DESIGNATIONS.includes(curDesig));
  });

  const [formData, setFormData] = useState(() => buildInitialFormData(user, departments, tenantId, currentUserCompany));

  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Reset form state only when modal opens or target user changes (never on tab switch)
  useEffect(() => {
    if (!isOpen) {
      prevOpenRef.current = false;
      prevUserIdRef.current = null;
      return;
    }

    const currentUserId = user?.user_id || (user ? 'edit-mode' : 'add-mode');
    const isFirstOpen = !prevOpenRef.current;
    const isDifferentUser = prevUserIdRef.current !== currentUserId;

    // If modal is already open for this exact user, do NOT reset activeStep or formData!
    if (!isFirstOpen && !isDifferentUser) {
      return;
    }

    prevOpenRef.current = true;
    prevUserIdRef.current = currentUserId;

    let isMounted = true;
    const initTenantIdSync = user?.tenant_id || user?.module_access?._tenantId || tenantId || '';
    const initCompanySync = user?.company || currentUserCompany || '';
    const initialState = buildInitialFormData(user, departments, tenantId, currentUserCompany);

    setCustomBranchNameInput(false);
    setCustomBranchDraft('');
    setCustomLocationInput(false);
    const curDesig = user?.emp_designation || '';
    const isCustomDesig = Boolean(curDesig && !DESIGNATIONS.includes(curDesig));
    setCustomDesignationInput(isCustomDesig);
    setActiveStep('personal');
    setErrorMsg('');
    setFormData(initialState);

    const seedTenantKey = initTenantIdSync || initCompanySync;
    if (seedTenantKey) {
      resolveKnownTenant(seedTenantKey)
        .then(known => {
          if (!isMounted || !known) return;
          setResolvedTenant(prev => ({
            tenantId: initTenantIdSync || known.tenantId || prev.tenantId,
            tenantCode: known.tenantCode || prev.tenantCode,
            companyName: known.companyName || currentUserCompany || prev.companyName
          }));
          setFormData(prev => ({
            ...prev,
            tenant_id: prev.tenant_id || known.tenantId || '',
            company: prev.company || known.companyName || ''
          }));
        })
        .catch(() => {});
    }

    return () => { isMounted = false; };
  }, [isOpen, user?.user_id, user, departments, tenantId, currentUserCompany]);

  // Load tenants catalog for Master Admin tenant selector
  useEffect(() => {
    let isMounted = true;
    if (isOpen && isMasterAdmin) {
      getAllTenantsWithSubscriptions()
        .then(res => {
          if (isMounted && res?.success && Array.isArray(res.tenants)) {
            setAvailableTenants(res.tenants);
          }
        })
        .catch(() => {});
    }
    return () => { isMounted = false; };
  }, [isOpen, isMasterAdmin]);

  // Load branches strictly for the active tenant (never falling back to 'Swan Hosting')
  const activeTenantLookupKey = formData.tenant_id || user?.company || currentUserCompany || '';
  useEffect(() => {
    let isMounted = true;
    if (!isOpen || !activeTenantLookupKey) return;

    getTenantBranches(activeTenantLookupKey)
      .then(res => {
        if (!isMounted) return;
        const rawBranches = res?.success && Array.isArray(res.branches) ? res.branches : [];
        const activeList = rawBranches.filter(b => b?.is_active !== false);
        setAvailableBranches(activeList);

        const tenantMeta = res?.tenant || {};
        if (tenantMeta.tenantId || tenantMeta.tenantCode || tenantMeta.companyName) {
          setResolvedTenant(prev => ({
            tenantId: tenantMeta.tenantId || prev.tenantId,
            tenantCode: tenantMeta.tenantCode || prev.tenantCode,
            companyName: tenantMeta.companyName || prev.companyName
          }));
        }

        if (user) {
          const ma = user.module_access || {};
          const curBranchName = String(user.branch_name || ma.branch_name || '').trim();
          const curComp = String(user.company || '').trim();
          const curLocName = String(user.work_location_name || ma.work_location_name || '').trim();
          const isExplicitAll = ma.assigned_branch_scope === 'ALL' || (Array.isArray(ma.assigned_branches) && ma.assigned_branches.some(b => String(b).toUpperCase() === 'ALL'));

          let resolvedBranchName = isExplicitAll ? 'All Branches' : curBranchName;

          if (!isExplicitAll && !curBranchName && curComp) {
            const matchedByCode = activeList.find(
              b => String(b.custom_code || '').trim().toLowerCase() === curComp.toLowerCase() ||
                   String(b.branch_name || '').trim().toLowerCase() === curComp.toLowerCase() ||
                   String(b.branch_code || '').trim().toLowerCase() === curComp.toLowerCase()
            );
            if (matchedByCode) {
              resolvedBranchName = matchedByCode.branch_name;
            } else if (tenantMeta.companyName && curComp.toLowerCase() !== tenantMeta.companyName.toLowerCase()) {
              resolvedBranchName = curComp;
            }
          }

          if (curLocName && curLocName !== 'All Branches' && !resolveSite(activeList, user.work_location_branch_code || curLocName)) {
            setCustomLocationInput(true);
          }

          setFormData(prev => {
            const next = {
              ...prev,
              tenant_id: prev.tenant_id || tenantMeta.tenantId || '',
              company: prev.company || tenantMeta.companyName || '',
              branch_name: prev.branch_name || resolvedBranchName || ''
            };
            if (!isExplicitAll && activeList.length > 0 && (next.assigned_branch_names || []).length === 0 && next.branch_name) {
              const matchedCur = activeList.find(
                b => b.branch_name.toLowerCase() === next.branch_name.toLowerCase() ||
                     String(b.custom_code || '').trim().toLowerCase() === next.branch_name.toLowerCase() ||
                     String(b.branch_code || '').trim().toLowerCase() === next.branch_name.toLowerCase()
              );
              if (matchedCur) {
                const tok = resolveCompanyTokenForBranch(matchedCur, tenantMeta.companyName);
                next.branch_name = matchedCur.branch_name;
                next.assigned_branch_names = [matchedCur.branch_name];
                next.assigned_branches = [tok];
                next.assigned_branch_codes = matchedCur.branch_code ? [matchedCur.branch_code] : [];
              } else {
                next.assigned_branch_names = [next.branch_name];
              }
            }
            return next;
          });
        } else {
          setFormData(prev => {
            const next = { ...prev };
            let updated = false;
            if (!next.tenant_id && tenantMeta.tenantId) {
              next.tenant_id = tenantMeta.tenantId;
              updated = true;
            }
            if (!next.company && tenantMeta.companyName) {
              next.company = tenantMeta.companyName;
              updated = true;
            }
            const curCompLower = String(currentUserCompany || '').trim().toLowerCase();
            if (!next.branch_name && curCompLower && curCompLower !== String(tenantMeta.companyName || '').trim().toLowerCase()) {
              const matchedCur = activeList.find(
                b => String(b.custom_code || '').trim().toLowerCase() === curCompLower ||
                     String(b.branch_name || '').trim().toLowerCase() === curCompLower ||
                     String(b.branch_code || '').trim().toLowerCase() === curCompLower
              );
              if (matchedCur) {
                const companyToken = resolveCompanyTokenForBranch(matchedCur, tenantMeta.companyName);
                next.branch_name = matchedCur.branch_name;
                next.company = companyToken;
                next.assigned_branch_scope = 'SINGLE';
                next.assigned_branches = [companyToken];
                next.assigned_branch_names = [matchedCur.branch_name];
                next.assigned_branch_codes = matchedCur.branch_code ? [matchedCur.branch_code] : [];
                if (matchedCur.location_type) next.work_location_type = matchedCur.location_type;
                if (!next.work_location_name) next.work_location_name = matchedCur.branch_name;
                updated = true;
              }
            }
            return updated ? next : prev;
          });
        }
      })
      .catch(() => {});

    return () => { isMounted = false; };
  }, [isOpen, activeTenantLookupKey, user, currentUserCompany]);

  // If Master Admin switches to a different tenant inside the modal, fetch reporting employees for that tenant
  useEffect(() => {
    let isMounted = true;
    const chosenTenantId = formData.tenant_id || '';
    if (!isOpen || !isMasterAdmin || !chosenTenantId || (tenantId && chosenTenantId === tenantId)) {
      return;
    }
    if (Array.isArray(tenantEmployeesByTenant[chosenTenantId])) {
      return;
    }
    getTeamMembers(resolvedTenant.companyName || formData.company || '', chosenTenantId)
      .then(list => {
        if (isMounted && Array.isArray(list)) {
          setTenantEmployeesByTenant(prev => ({ ...prev, [chosenTenantId]: list }));
        }
      })
      .catch(() => {});
    return () => { isMounted = false; };
  }, [isOpen, isMasterAdmin, formData.tenant_id, formData.company, resolvedTenant.companyName, tenantId, tenantEmployeesByTenant]);

  const effectiveEmployees = useMemo(() => {
    const chosenTenantId = formData.tenant_id || '';
    if (isMasterAdmin && chosenTenantId && chosenTenantId !== tenantId && Array.isArray(tenantEmployeesByTenant[chosenTenantId])) {
      return tenantEmployeesByTenant[chosenTenantId];
    }
    return allEmployees;
  }, [isMasterAdmin, formData.tenant_id, tenantId, tenantEmployeesByTenant, allEmployees]);

  // Load tenant/branch attendance shifts dynamically using active tenant + branch
  const activeTenantCompanyName = resolvedTenant.companyName || currentUserCompany || '';
  const shiftLookupTenantId = formData.tenant_id || resolvedTenant.tenantId || tenantId || null;
  const workPlants = useMemo(() => availableBranches.filter(plant =>
    plant.branch_code && (!shiftLookupTenantId || !plant.tenant_id || plant.tenant_id === shiftLookupTenantId)
  ), [availableBranches, shiftLookupTenantId]);
  const workPlant = resolveSite(workPlants, formData.work_location_branch_code || formData.work_location_name);
  const shiftLookupCompany = formData.company || activeTenantCompanyName || '';
  const shiftLookupBranch = formData.branch_name && formData.branch_name !== 'All Branches'
    ? formData.branch_name
    : (formData.work_location_name && formData.work_location_name !== 'All Branches' ? formData.work_location_name : '');

  useEffect(() => {
    let isMounted = true;
    if (isOpen && (shiftLookupTenantId || shiftLookupCompany)) {
      getTenantAttendancePolicy(shiftLookupTenantId, shiftLookupCompany, shiftLookupBranch)
        .then(res => {
          if (isMounted && res?.success && res.data) {
            const pol = res.data;
            let shifts = [];
            if (Array.isArray(pol.shifts) && pol.shifts.length > 0) {
              shifts = pol.shifts;
            } else if (pol.shift_name) {
              shifts = [{
                id: 'shift_default',
                shift_name: pol.shift_name,
                start_time: pol.start_time || '09:00',
                end_time: pol.end_time || '18:30',
                is_default: true
              }];
            }
            setAvailableShifts(shifts);
          }
        })
        .catch(() => {});
    }
    return () => { isMounted = false; };
  }, [isOpen, shiftLookupTenantId, shiftLookupCompany, shiftLookupBranch]);

  const branchChips = useMemo(
    () => buildBranchChipList(formData, availableBranches, activeTenantCompanyName),
    [formData, availableBranches, activeTenantCompanyName]
  );

  if (!isOpen) return null;

  const handleChange = (field, val) => {
    setFormData(prev => ({ ...prev, [field]: val }));
    if (errorMsg) setErrorMsg('');
  };

  const isAllBranchesSelected = formData.assigned_branch_scope === 'ALL' ||
    (Array.isArray(formData.assigned_branches) && formData.assigned_branches.some(b => String(b).toUpperCase() === 'ALL'));

  const handleSelectAllBranches = () => {
    setCustomBranchNameInput(false);
    setCustomBranchDraft('');
    setFormData(prev => ({
      ...prev,
      branch_name: 'All Branches',
      assigned_branch_scope: 'ALL',
      assigned_branches: ['ALL'],
      assigned_branch_names: ['All Branches'],
      assigned_branch_codes: ['ALL'],
      company: activeTenantCompanyName || prev.company || '',
      work_location_name: prev.work_location_name || 'All Branches'
    }));
  };

  const handleClearAllBranches = () => {
    setFormData(prev => ({
      ...prev,
      branch_name: '',
      assigned_branch_scope: 'SINGLE',
      assigned_branches: [],
      assigned_branch_names: [],
      assigned_branch_codes: [],
      company: activeTenantCompanyName || prev.company || '',
      ...(prev.work_location_name === 'All Branches' ? { work_location_name: '' } : {})
    }));
  };

  const handleToggleBranchFromList = (branchName) => {
    const matched = availableBranches.find(b => b.branch_name === branchName);
    if (!matched) return;
    const chipKey = String(matched.branch_code || matched.branch_name).toLowerCase();
    const exists = !isAllBranchesSelected && branchChips.some(c => c.key === chipKey);
    const nextChips = exists
      ? branchChips.filter(c => c.key !== chipKey)
      : [
          ...(isAllBranchesSelected ? [] : branchChips),
          {
            key: chipKey,
            branchName: matched.branch_name,
            branchCode: matched.branch_code || '',
            customCode: matched.custom_code || '',
            companyToken: resolveCompanyTokenForBranch(matched, activeTenantCompanyName),
            locationType: matched.location_type || ''
          }
        ];
    if (matched && !exists) setCustomLocationInput(false);
    setFormData(prev => mergeChipsIntoFormState(prev, nextChips, activeTenantCompanyName));
  };

  const handleAddCustomBranchChip = () => {
    const clean = customBranchDraft.trim();
    if (!clean) return;
    setFormData(prev => {
      const base = isAllBranchesSelected
        ? { ...prev, branch_name: '', assigned_branch_scope: 'SINGLE', assigned_branches: [], assigned_branch_names: [], assigned_branch_codes: [] }
        : prev;
      return commitPendingCustomBranch(base, clean, availableBranches, activeTenantCompanyName);
    });
    setCustomBranchDraft('');
  };

  const handleRemoveBranchChip = (chipKey) => {
    const nextChips = branchChips.filter(c => c.key !== chipKey);
    setFormData(prev => mergeChipsIntoFormState(prev, nextChips, activeTenantCompanyName));
  };

  const handlePromotePrimaryChip = (chipKey) => {
    const targetChip = branchChips.find(c => c.key === chipKey);
    if (!targetChip) return;
    const reordered = [targetChip, ...branchChips.filter(c => c.key !== chipKey)];
    setFormData(prev => mergeChipsIntoFormState(prev, reordered, activeTenantCompanyName));
  };

  const buildFinalBranchPayload = (draftText) => {
    const base = isAllBranchesSelected
      ? {
          ...formData,
          branch_name: 'All Branches',
          assigned_branch_scope: 'ALL',
          assigned_branches: ['ALL'],
          assigned_branch_names: ['All Branches'],
          assigned_branch_codes: ['ALL'],
          company: formData.company || activeTenantCompanyName || ''
        }
      : mergeChipsIntoFormState(formData, branchChips, activeTenantCompanyName);
    if (customBranchNameInput && String(draftText || '').trim()) {
      const prepared = base.assigned_branch_scope === 'ALL'
        ? { ...base, branch_name: '', assigned_branch_scope: 'SINGLE', assigned_branches: [], assigned_branch_names: [], assigned_branch_codes: [] }
        : base;
      return commitPendingCustomBranch(prepared, draftText, availableBranches, activeTenantCompanyName);
    }
    return base;
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!formData.emp_name.trim()) {
      setActiveStep('personal');
      setErrorMsg('Full Name is required');
      return;
    }
    if (!isEdit && !formData.email.trim()) {
      setActiveStep('personal');
      setErrorMsg('Email address is required for new accounts');
      return;
    }
    if (!isEdit && (!formData.password || formData.password.length < 6)) {
      setActiveStep('auth');
      setErrorMsg('Password must be at least 6 characters');
      return;
    }

    const syncedData = buildFinalBranchPayload(customBranchDraft);
    const resolvedTenantId = syncedData.tenant_id || resolvedTenant.tenantId || tenantId || '';
    const resolvedCompany = syncedData.company || activeTenantCompanyName || '';
    const resolvedVehicle = syncedData.vehicle_type || 'BIKE';
    const resolvedConveyance = resolvedVehicle === 'NONE'
      ? 0
      : (syncedData.conveyance_rate_per_km ?? 4.50);

    const payload = {
      ...syncedData,
      tenant_id: resolvedTenantId,
      company: resolvedCompany,
      vehicle_type: resolvedVehicle,
      conveyance_rate_per_km: resolvedConveyance,
      emp_id: syncedData.emp_id?.trim() || (isEdit ? (user?.emp_id || '') : `EMP-${Date.now().toString().slice(-5)}`)
    };

    const selectedPlant = resolveSite(workPlants, syncedData.work_location_branch_code || syncedData.work_location_name);
    if (!selectedPlant && (syncedData.work_location_branch_code ||
        (syncedData.work_location_name && ['OFFICE', 'HYBRID'].includes(syncedData.attendance_working_mode)
          && syncedData.tracking_policy !== 'ATTENDANCE_ONLY'))) {
      setActiveStep('job');
      setErrorMsg('Select a verified work plant from this workspace in Location / Branch / Plant Name.');
      return;
    }
    payload.work_location_branch_code = selectedPlant?.branch_code || '';
    payload.attendance_working_mode = syncedData.attendance_working_mode || '';
    onSave(payload);
  };

  const handleDraftClick = () => {
    if (!formData.emp_name.trim() && !formData.email.trim() && !formData.emp_id.trim()) {
      setErrorMsg('Please enter at least an Emp Name, Email, or Emp ID to save as Draft.');
      return;
    }
    const syncedData = buildFinalBranchPayload(customBranchDraft);
    const fallbackId = syncedData.emp_id?.trim() || `DRAFT-${Date.now().toString().slice(-6)}`;
    const fallbackEmail = syncedData.email?.trim() || `${fallbackId.toLowerCase()}@draft.local`;
    const fallbackPassword = syncedData.password || 'DraftPass@123';
    onSaveDraft({
      ...syncedData,
      tenant_id: syncedData.tenant_id || resolvedTenant.tenantId || tenantId || '',
      company: syncedData.company || activeTenantCompanyName || '',
      conveyance_rate_per_km: syncedData.vehicle_type === 'NONE' ? 0 : (syncedData.conveyance_rate_per_km ?? 4.50),
      emp_id: fallbackId,
      email: fallbackEmail,
      password: fallbackPassword,
      emp_status: 'Draft',
      emp_name: syncedData.emp_name?.trim() || 'Draft Employee'
    });
  };

  const steps = [
    { id: 'personal', label: '1. Personal & Contact', icon: User },
    { id: 'job', label: '2. Job & Location', icon: Building },
    { id: 'reporting', label: '3. Reporting & HOD', icon: Users },
    ...(!isEdit ? [{ id: 'auth', label: '4. Login Credentials', icon: Key }] : [])
  ];

  return (
    <div className="crm-saas-modal-backdrop z-[1050]">
      <div className="crm-saas-modal w-full max-w-[740px] max-h-[92vh] flex flex-col overflow-hidden p-0">
        {/* Header */}
        <div className="px-7 py-5 border-0 border-b border-solid border-line flex justify-between items-center bg-surface shrink-0">
          <div>
            <h3 className="m-0 text-[1.15rem] font-bold text-ink flex items-center gap-2 tracking-[-0.01em]">
              <User size={20} className="text-accent shrink-0" />
              {isEdit ? `Edit User: ${user.emp_name || user.email}` : 'Add New User'}
            </h3>
            <p className="m-0 mt-1 text-xs text-muted">
              {isEdit ? 'Update employee profile, organizational mapping and status' : 'Create a new user account with employee details and credentials'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="border-0 bg-transparent hover:bg-raised cursor-pointer text-muted hover:text-ink p-1.5 rounded-lg flex items-center justify-center transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Wizard Step Tabs */}
        <div className="flex border-0 border-b border-solid border-line bg-canvas/70 px-4 overflow-x-auto gap-1 shrink-0">
          {steps.map(s => {
            const Icon = s.icon;
            const isActive = activeStep === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveStep(s.id)}
                className={`px-4 py-3 border-0 border-b-2 border-solid bg-transparent text-[0.82rem] cursor-pointer flex items-center gap-2 whitespace-nowrap transition-all ${
                  isActive
                    ? 'border-accent text-accent font-bold'
                    : 'border-transparent text-muted hover:text-ink font-medium'
                }`}
              >
                <Icon size={16} />
                {s.label}
              </button>
            );
          })}
        </div>

        {/* Error Notice */}
        {errorMsg && (
          <div className="mx-7 mt-4 px-4 py-2.5 rounded-xl bg-red-500/10 border border-solid border-red-500/25 text-red-600 text-[0.82rem] font-medium flex items-center gap-2 shrink-0">
            <AlertCircle size={16} className="shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden min-h-0">
          <div className="flex-1 overflow-y-auto px-7 py-6 min-h-0">
            
            {/* Step 1: Personal & Contact */}
            {activeStep === 'personal' && (
              <div className="flex flex-col gap-5">
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4">
                  <div>
                    <label className="block text-[0.78rem] font-semibold mb-1.5 text-ink">
                      Full Name *
                    </label>
                    <div className="relative">
                      <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                      <input
                        type="text"
                        required
                        value={formData.emp_name}
                        onChange={e => handleChange('emp_name', e.target.value)}
                        placeholder="e.g. Rahul Sharma"
                        className="crm-saas-input border border-solid border-line-strong w-full py-2.5 pr-3 pl-9 text-[0.85rem] box-border"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[0.78rem] font-semibold mb-1.5 text-ink">
                      Email Address *
                    </label>
                    <div className="relative">
                      <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                      <input
                        type="email"
                        required
                        value={formData.email}
                        onChange={e => handleChange('email', e.target.value)}
                        placeholder={getTenantPlaceholderEmail(resolvedTenant)}
                        className="crm-saas-input border border-solid border-line-strong w-full py-2.5 pr-3 pl-9 text-[0.85rem] box-border"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[0.78rem] font-semibold mb-1.5 text-ink">
                      Primary Mobile Number
                    </label>
                    <div className="relative">
                      <Phone size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                      <input
                        type="tel"
                        value={formData.emp_mobile}
                        onChange={e => handleChange('emp_mobile', e.target.value)}
                        placeholder="10-digit mobile"
                        className="crm-saas-input border border-solid border-line-strong w-full py-2.5 pr-3 pl-9 text-[0.85rem] tabular-nums box-border"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[0.78rem] font-semibold mb-1.5 text-ink">
                      Alternate Mobile Number
                    </label>
                    <div className="relative">
                      <Phone size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                      <input
                        type="tel"
                        value={formData.emp_alt_mobile}
                        onChange={e => handleChange('emp_alt_mobile', e.target.value)}
                        placeholder="Emergency / alternate mobile"
                        className="crm-saas-input border border-solid border-line-strong w-full py-2.5 pr-3 pl-9 text-[0.85rem] tabular-nums box-border"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Step 2: Job & Location */}
            {activeStep === 'job' && (
              <div className="flex flex-col gap-4.5">
                {/* Tenant Workspace Bar (Never exposes raw UUID) */}
                <div className="flex items-center justify-between gap-3 flex-wrap px-3.5 py-2.5 rounded-xl bg-raised border border-solid border-line">
                  <div className="flex items-center gap-2 text-[0.78rem] font-semibold text-muted">
                    <Building size={15} className="text-accent shrink-0" />
                    <span>Organization / Tenant Workspace</span>
                  </div>
                  {isMasterAdmin && availableTenants.length > 0 ? (
                    <select
                      value={formData.tenant_id || resolvedTenant.tenantId || ''}
                      onChange={e => {
                        const nextTid = e.target.value;
                        const matchedT = availableTenants.find(t => t.id === nextTid);
                        const tName = matchedT?.name || '';
                        const tCode = matchedT?.tenant_code || '';
                        setResolvedTenant({ tenantId: nextTid, tenantCode: tCode, companyName: tName });
                        setCustomBranchNameInput(false);
                        setCustomBranchDraft('');
                        setCustomLocationInput(false);
                        setFormData(prev => ({
                          ...prev,
                          tenant_id: nextTid,
                          company: tName,
                          branch_name: '',
                          assigned_branch_scope: 'SINGLE',
                          assigned_branches: [],
                          assigned_branch_names: [],
                          assigned_branch_codes: [],
                          work_location_name: '', work_location_branch_code: '', attendance_working_mode: '',
                          assigned_territory_locations: [],
                          assigned_shift: ''
                        }));
                      }}
                      className="crm-saas-input border border-solid border-line-strong px-3 py-1.5 text-[0.82rem] font-semibold min-w-[220px]"
                    >
                      {availableTenants.map(t => (
                        <option key={t.id} value={t.id}>
                          {t.tenant_code ? `${t.tenant_code} · ` : ''}{t.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="text-[0.78rem] font-bold text-blue-600 bg-blue-500/10 border border-solid border-blue-500/25 px-2.5 py-1 rounded-full">
                      {resolvedTenant.tenantCode ? `${resolvedTenant.tenantCode} · ` : ''}
                      {resolvedTenant.companyName || currentUserCompany || formData.company || 'Current Workspace'}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4">
                  <div>
                    <label className="block text-[0.78rem] font-semibold mb-1.5 text-ink">
                      Employee Code / ID
                    </label>
                    <input
                      type="text"
                      value={formData.emp_id}
                      onChange={e => handleChange('emp_id', e.target.value)}
                      placeholder="e.g. EMP-0104"
                      className="crm-saas-input border border-solid border-line-strong w-full py-2.5 px-3 text-[0.85rem] tabular-nums box-border"
                    />
                  </div>

                  <div>
                    <label className="block text-[0.78rem] font-semibold mb-1.5 text-ink">
                      Status
                    </label>
                    <select
                      value={formData.emp_status}
                      onChange={e => handleChange('emp_status', e.target.value)}
                      className="crm-saas-input border border-solid border-line-strong w-full py-2.5 px-3 text-[0.85rem] box-border"
                    >
                      {EMP_STATUS_OPTIONS.map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[0.78rem] font-semibold mb-1.5 text-ink">
                      Department
                    </label>
                    <select
                      value={formData.emp_department}
                      onChange={e => handleChange('emp_department', e.target.value)}
                      className="crm-saas-input border border-solid border-line-strong w-full py-2.5 px-3 text-[0.85rem] box-border"
                    >
                      <option value="">-- Select Department --</option>
                      {departments.map(d => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[0.78rem] font-semibold mb-1.5 text-ink">
                      Sub-Department
                    </label>
                    <input
                      type="text"
                      value={formData.emp_sub_department}
                      onChange={e => handleChange('emp_sub_department', e.target.value)}
                      placeholder="e.g. North Region / Key Accounts"
                      className="crm-saas-input border border-solid border-line-strong w-full py-2.5 px-3 text-[0.85rem] box-border"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between items-center mb-1.5 gap-2">
                      <label className="text-[0.78rem] font-semibold text-ink m-0">
                        Designation
                      </label>
                      <button
                        type="button"
                        onClick={() => setCustomDesignationInput(v => !v)}
                        className="bg-transparent border-0 text-accent text-[0.72rem] font-semibold cursor-pointer p-0 hover:underline"
                      >
                        {customDesignationInput ? '← Select from List' : '+ Type Custom'}
                      </button>
                    </div>
                    {customDesignationInput ? (
                      <input
                        type="text"
                        value={formData.emp_designation || ''}
                        onChange={e => handleChange('emp_designation', e.target.value)}
                        placeholder="e.g. MIS Executive / Quality Engineer / Plant Head"
                        className="crm-saas-input border border-solid border-line-strong w-full py-2.5 px-3 text-[0.85rem] box-border"
                      />
                    ) : (
                      <select
                        value={formData.emp_designation}
                        onChange={e => {
                          const val = e.target.value;
                          if (val === '__custom__') {
                            setCustomDesignationInput(true);
                            return;
                          }
                          handleChange('emp_designation', val);
                        }}
                        className="crm-saas-input border border-solid border-line-strong w-full py-2.5 px-3 text-[0.85rem] box-border"
                      >
                        <option value="">-- Select Designation --</option>
                        {formData.emp_designation && !DESIGNATIONS.includes(formData.emp_designation) && (
                          <option value={formData.emp_designation}>{formData.emp_designation} (Current)</option>
                        )}
                        {DESIGNATIONS.map(d => (
                          <option key={d} value={d}>{d}</option>
                        ))}
                        <option value="__custom__">+ Type Custom Designation...</option>
                      </select>
                    )}
                  </div>

                  <div>
                    <label className="block text-[0.78rem] font-semibold mb-1.5 text-ink">
                      System Role & Access Template
                    </label>
                    <select
                      value={
                        formData.role_template_id 
                          ? `custom:${formData.role_template_id}` 
                          : (formData.role_preset_key ? `preset:${formData.role_preset_key}` : (formData.role || 'agent'))
                      }
                      onChange={e => {
                        const val = e.target.value;
                        if (val.startsWith('custom:')) {
                          const tId = val.replace('custom:', '');
                          handleChange('role_template_id', tId);
                          handleChange('role_preset_key', '');
                          handleChange('role', 'agent');
                        } else if (val.startsWith('preset:')) {
                          const pKey = val.replace('preset:', '');
                          handleChange('role_template_id', '');
                          handleChange('role_preset_key', pKey);
                          const systemRoleMap = {
                            admin: 'Admin',
                            crm: 'agent',
                            telecaller: 'agent',
                            sales_coordinator: 'Sales',
                            process_coordinator: 'Supervisor',
                            hod_dept_head: 'Manager',
                            sales_manager: 'Manager',
                            sales_executive: 'Sales',
                            hr_recruiter: 'Recruiter',
                            read_only_viewer: 'agent'
                          };
                          handleChange('role', systemRoleMap[pKey] || 'agent');
                        } else {
                          handleChange('role_template_id', '');
                          handleChange('role_preset_key', '');
                          handleChange('role', val);
                        }
                      }}
                      className="crm-saas-input border border-solid border-line-strong w-full py-2.5 px-3 text-[0.85rem] box-border"
                    >
                      <optgroup label="Roles & Permissions Presets">
                        {ROLE_PRESETS.filter(p => p.key !== 'master_admin').map(preset => (
                          <option key={preset.key} value={`preset:${preset.key}`}>
                            {preset.name}
                          </option>
                        ))}
                      </optgroup>
                      {roleTemplates && roleTemplates.length > 0 && (
                        <optgroup label="Custom Role Templates (RBAC)">
                          {roleTemplates.map(rt => (
                            <option key={rt.id} value={`custom:${rt.id}`}>
                              {rt.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <optgroup label="System Base Fallback">
                        <option value="Admin">Admin</option>
                        <option value="Manager">Manager</option>
                        <option value="Supervisor">Supervisor</option>
                        <option value="Sales">Sales</option>
                        <option value="Recruiter">Recruiter</option>
                        <option value="Purchase">Purchase</option>
                        <option value="agent">Agent (Standard Staff)</option>
                      </optgroup>
                    </select>
                  </div>

                  <div>
                    <div className="flex justify-between items-center mb-1.5 gap-2">
                      <label className="text-[0.78rem] font-semibold text-ink m-0">
                        Branch Name
                      </label>
                    </div>

                    {/* Selected Branch Chips (Single / Multi / All Branches) */}
                    {(isAllBranchesSelected || branchChips.length > 0) && (
                      <div className="flex flex-wrap gap-1.5 mb-2 p-2 rounded-xl border border-solid border-line bg-raised">
                        {isAllBranchesSelected ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-500/10 text-blue-600 border border-solid border-blue-500/25 text-xs font-semibold">
                            <Globe size={12} />
                            <span>All Branches (Full Tenant Access)</span>
                            <button
                              type="button"
                              onClick={handleClearAllBranches}
                              aria-label="Remove All Branches"
                              className="bg-transparent border-0 p-0 cursor-pointer text-current inline-flex items-center hover:opacity-75"
                            >
                              <X size={12} />
                            </button>
                          </span>
                        ) : (
                          branchChips.map((chip, idx) => {
                            const isPrimaryChip = idx === 0;
                            const showPrimaryTag = branchChips.length > 1 && isPrimaryChip;
                            const chipShortUid = String(chip.branchCode || '').match(/^TNT\d+-(B\d+)$/i)?.[1]?.toUpperCase() || '';
                            const chipCompact = (typeof formatBranchStandard === 'function'
                              ? formatBranchStandard({ branch_code: chip.branchCode, branch_name: chip.branchName, custom_code: chip.customCode }, scopedAvailableBranches)
                              : '') || (chip.customCode && chipShortUid ? `${chip.customCode} · ${chipShortUid}` : (chip.customCode ? `${chip.customCode} · ${chip.branchName}` : chip.branchName));
                            const chipFullTip = (typeof formatBranchTooltip === 'function'
                              ? formatBranchTooltip({ branch_code: chip.branchCode, branch_name: chip.branchName, custom_code: chip.customCode }, scopedAvailableBranches)
                              : '') || (chip.branchName && chip.branchCode ? `${chip.branchName} — ${chip.branchCode}` : chip.branchName);
                            return (
                              <span
                                key={chip.key}
                                title={
                                  branchChips.length > 1 && !isPrimaryChip
                                    ? `Click to set "${chipFullTip}" as Primary branch`
                                    : chipFullTip
                                }
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.74rem] font-semibold max-w-full border border-solid ${
                                  isPrimaryChip
                                    ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30'
                                    : 'bg-blue-500/10 text-ink border-blue-500/25'
                                }`}
                              >
                                {showPrimaryTag && (
                                  <span className="text-[0.64rem] font-bold uppercase tracking-wide text-emerald-600">
                                    Primary ·
                                  </span>
                                )}
                                {branchChips.length > 1 && !isPrimaryChip && (
                                  <button
                                    type="button"
                                    onClick={() => handlePromotePrimaryChip(chip.key)}
                                    title="Set as Primary Branch"
                                    className="bg-transparent border-0 p-0 cursor-pointer text-muted hover:text-amber-500 inline-flex items-center"
                                  >
                                    <Star size={11} />
                                  </button>
                                )}
                                <span className="overflow-hidden text-ellipsis whitespace-nowrap font-mono">
                                  {chipCompact}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveBranchChip(chip.key)}
                                  aria-label={`Remove ${chip.branchName}`}
                                  className="bg-transparent border-0 p-0 cursor-pointer text-current inline-flex items-center opacity-80 hover:opacity-100"
                                >
                                  <X size={12} />
                                </button>
                              </span>
                            );
                          })
                        )}
                      </div>
                    )}

                    {/* Branch Selector Dropdown (supports 1, 2+, or All Branches — registered branches only) */}
                    {scopedAvailableBranches.length > 0 ? (
                      <UniversalBranchSelect
                        onChange={val => {
                          if (!val) return;
                          if (val === '__ALL__') {
                            handleSelectAllBranches();
                            return;
                          }
                          handleToggleBranchFromList(val);
                        }}
                        branches={scopedAvailableBranches}
                        value=""
                        valueField="name"
                        mode="form"
                        hideAllOption
                        selectedValues={
                          isAllBranchesSelected
                            ? ['__ALL__']
                            : branchChips.flatMap(c => [c.name, c.label, c.code, c.key].filter(Boolean))
                        }
                        extraTopOptions={
                          canGrantAllBranches
                            ? [{ value: '__ALL__', label: 'All Branches (Full Tenant Access)', isAll: true }]
                            : []
                        }
                        placeholder={
                          isAllBranchesSelected
                            ? 'Switch to specific branch...'
                            : branchChips.length > 0
                              ? `+ Add / toggle branch (${branchChips.length} selected)...`
                              : (canGrantAllBranches ? '-- Select Branch or All Branches --' : '-- Select Assigned Branch --')
                        }
                        title="BRANCH NAME"
                        portalZIndex={110050}
                        triggerStyle={{
                          minHeight: '38px',
                          borderRadius: '8px'
                        }}
                      />
                    ) : (
                      <div className="px-3 py-2.5 rounded-lg border border-dashed border-line-strong bg-canvas text-[0.76rem] text-muted leading-snug">
                        No registered branches available for this workspace. Please register a branch first in <strong>Settings → Business Profile &amp; Branches</strong>.
                      </div>
                    )}

                    {(isAllBranchesSelected || branchChips.length > 1) && (
                      <div className="text-[0.7rem] text-muted mt-1 leading-snug tabular-nums">
                        {isAllBranchesSelected
                          ? 'User can view & manage data across every branch in this organization.'
                          : `Multi-branch enabled (${branchChips.length} branches). Primary chip sets the default branch.`}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-[0.78rem] font-semibold mb-1.5 text-ink">
                      Work Location Type
                    </label>
                    <select
                      value={formData.work_location_type}
                      onChange={e => handleChange('work_location_type', e.target.value)}
                      className="crm-saas-input border border-solid border-line-strong w-full py-2.5 px-3 text-[0.85rem] box-border"
                    >
                      {WORK_LOCATION_TYPES.map(l => (
                        <option key={l} value={l}>{l}</option>
                      ))}
                      {formData.work_location_type && !WORK_LOCATION_TYPES.includes(formData.work_location_type) && (
                        <option value={formData.work_location_type}>{formData.work_location_type}</option>
                      )}
                    </select>
                  </div>

                  {TERRITORY_WORK_LOCATION_TYPES.has(formData.work_location_type) && (
                    <TerritoryLocationPicker
                      chips={Array.isArray(formData.assigned_territory_locations) ? formData.assigned_territory_locations : []}
                      onChange={nextChips => handleChange('assigned_territory_locations', nextChips)}
                      tenantId={resolvedTenant.tenantId || formData.tenant_id || tenantId || ''}
                    />
                  )}

                  <div className="col-span-full">
                    <div className="flex justify-between items-center mb-1.5">
                      <label className="text-[0.78rem] font-semibold text-ink m-0">
                        Location / Branch / Plant Name
                      </label>
                      {availableBranches.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setCustomLocationInput(!customLocationInput)}
                          className="bg-transparent border-0 text-accent text-[0.72rem] font-semibold cursor-pointer p-0 hover:underline"
                        >
                          {customLocationInput ? '← Select from Created Branches' : '+ Type Custom Location'}
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <MapPin size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none z-10" />
                      {!customLocationInput && workPlants.length > 0 ? (
                        <UniversalBranchSelect
                          valueField="branch_code"
                          value={workPlant?.branch_code || ''}
                          onChange={val => {
                            const plant = resolveSite(workPlants, val);
                            setFormData(prev => ({ ...prev, work_location_name: plant?.branch_name || val,
                              work_location_branch_code: plant?.branch_code || '', work_location_type: plant?.location_type || prev.work_location_type }));
                          }}
                          branches={workPlants}
                          placeholder="Select Branch Office / Plant"
                          title="BRANCH OFFICE / PLANT"
                          triggerStyle={{
                            paddingLeft: '2.2rem',
                            minHeight: '38px',
                            borderRadius: '8px'
                          }}
                        />
                      ) : (
                        <input
                          type="text"
                          value={formData.work_location_name || ''}
                          onChange={e => setFormData(prev => ({ ...prev, work_location_name: e.target.value, work_location_branch_code: '' }))}
                          placeholder="e.g. Head Office / Factory Unit 1 / Field Territory"
                          className="crm-saas-input border border-solid border-line-strong w-full py-2.5 pr-3 pl-9 text-[0.85rem] box-border"
                        />
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[0.78rem] font-semibold mb-1.5 text-ink">
                      Assigned Attendance Shift (Default)
                    </label>
                    <select
                      value={formData.assigned_shift || ''}
                      onChange={e => handleChange('assigned_shift', e.target.value)}
                      className="crm-saas-input border border-solid border-line-strong w-full py-2.5 px-3 text-[0.85rem] box-border"
                    >
                      <option value="">-- Auto-Detect Shift (Recommended) --</option>
                      {availableShifts.length > 0 ? (
                        <>
                          {availableShifts.map((s, idx) => (
                            <option key={s.id || s.shift_code || idx} value={s.shift_name}>
                              {s.shift_name} ({s.start_time} - {s.end_time}){s.is_default ? ' (Default)' : ''}
                            </option>
                          ))}
                          {formData.assigned_shift && !availableShifts.some(s => s.shift_name === formData.assigned_shift) && (
                            <option value={formData.assigned_shift}>
                              {formData.assigned_shift} (Assigned)
                            </option>
                          )}
                        </>
                      ) : (
                        <>
                          <option value="Regular Shift">Regular / General Shift (09:00 - 18:30)</option>
                          <option value="Shift A (Morning Production)">Shift A (Morning, 06:00 - 14:30)</option>
                          <option value="Shift B (Evening Production)">Shift B (Evening, 14:30 - 23:00)</option>
                          <option value="Shift C (Night Production)">Shift C (Night, 23:00 - 07:30)</option>
                        </>
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[0.78rem] font-semibold mb-1.5 text-ink">
                      Monthly Salary Amount (₹ / Month)
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-muted text-[0.88rem] pointer-events-none">
                        ₹
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="100"
                        value={formData.salary_amount !== undefined && formData.salary_amount !== null ? formData.salary_amount : ''}
                        onChange={e => handleChange('salary_amount', e.target.value)}
                        placeholder="e.g. 35000"
                        className="crm-saas-input border border-solid border-line-strong w-full py-2.5 pr-3 pl-7 text-[0.85rem] tabular-nums box-border"
                      />
                    </div>
                  </div>

                  {/* Attendance & Field Tracking Policy */}
                  <div className="col-span-full p-4 bg-raised rounded-xl border border-solid border-line mt-1">
                    <div className="flex items-center justify-between mb-2.5 gap-2">
                      <label className="text-[0.82rem] font-bold text-ink">
                        📍 Attendance & Field GPS Policy
                      </label>
                      <span className="text-[0.72rem] font-semibold text-blue-600 bg-blue-500/10 border border-solid border-blue-500/20 px-2 py-0.5 rounded-full">
                        Quota Managed
                      </span>
                    </div>

                    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-2 mb-2.5">
                      <label className={`flex items-center gap-2 px-3 py-2 rounded-lg border-[1.5px] border-solid cursor-pointer text-[0.78rem] font-semibold transition-all ${
                        formData.tracking_policy === 'ATTENDANCE_ONLY'
                          ? 'border-indigo-500 bg-indigo-500/10 text-ink'
                          : 'border-line bg-surface text-ink hover:border-line-strong'
                      }`}>
                        <input
                          type="radio"
                          name="tracking_policy"
                          value="ATTENDANCE_ONLY"
                          checked={formData.tracking_policy === 'ATTENDANCE_ONLY'}
                          onChange={() => handleChange('tracking_policy', 'ATTENDANCE_ONLY')}
                          className="border-0 accent-indigo-600 cursor-pointer"
                        />
                        <span>🏢 Only Attendance (No Permission Required)</span>
                      </label>

                      <label className={`flex items-center gap-2 px-3 py-2 rounded-lg border-[1.5px] border-solid cursor-pointer text-[0.78rem] font-semibold transition-all ${
                        formData.tracking_policy === 'PUNCH_ONLY'
                          ? 'border-blue-500 bg-blue-500/10 text-ink'
                          : 'border-line bg-surface text-ink hover:border-line-strong'
                      }`}>
                        <input
                          type="radio"
                          name="tracking_policy"
                          value="PUNCH_ONLY"
                          checked={formData.tracking_policy === 'PUNCH_ONLY'}
                          onChange={() => handleChange('tracking_policy', 'PUNCH_ONLY')}
                          className="border-0 accent-blue-600 cursor-pointer"
                        />
                        <span>📍 Punch GPS Only (Office/Plant)</span>
                      </label>

                      <label className={`flex items-center gap-2 px-3 py-2 rounded-lg border-[1.5px] border-solid cursor-pointer text-[0.78rem] font-semibold transition-all ${
                        formData.tracking_policy === 'LIVE_TRACKING'
                          ? 'border-emerald-500 bg-emerald-500/10 text-ink'
                          : 'border-line bg-surface text-ink hover:border-line-strong'
                      }`}>
                        <input
                          type="radio"
                          name="tracking_policy"
                          value="LIVE_TRACKING"
                          checked={formData.tracking_policy === 'LIVE_TRACKING'}
                          onChange={() => handleChange('tracking_policy', 'LIVE_TRACKING')}
                          className="border-0 accent-emerald-600 cursor-pointer"
                        />
                        <span>🚗 Live Tracking (Field Force)</span>
                      </label>
                    </div>

                    <div className="mt-4">
                      <AttendanceWorkingMode form={formData} branches={workPlants}
                        onChange={value => handleChange('attendance_working_mode', value)} />
                    </div>
                    {formData.tracking_policy === 'LIVE_TRACKING' && (
                      <div className="my-2 px-3 py-2 rounded-lg bg-emerald-500/10 border border-solid border-emerald-500/25 text-[0.74rem] text-emerald-600 flex items-center gap-2">
                        <span>📱</span>
                        <span><strong>Auto-Protected:</strong> Android & iOS mobile app access is automatically guaranteed for Field Force tracking.</span>
                      </div>
                    )}

                    {formData.tracking_policy === 'LIVE_TRACKING' && (
                      <div className="grid grid-cols-2 gap-3 mt-2 pt-2.5 border-0 border-t border-dashed border-line">
                        <div>
                          <label className="block text-[0.74rem] font-semibold mb-1 text-muted">
                            Vehicle Type
                          </label>
                          <select
                            value={formData.vehicle_type || 'BIKE'}
                            onChange={e => {
                              const v = e.target.value;
                              handleChange('vehicle_type', v);
                              if (v === 'NONE') handleChange('conveyance_rate_per_km', 0);
                              else if (v === 'BIKE') handleChange('conveyance_rate_per_km', 4.50);
                              else if (v === 'CAR') handleChange('conveyance_rate_per_km', 9.00);
                              else handleChange('conveyance_rate_per_km', 2.50);
                            }}
                            className="crm-saas-input border border-solid border-line-strong w-full py-2 px-2.5 text-[0.8rem] box-border"
                          >
                            <option value="NONE">None / No Vehicle (₹0/KM)</option>
                            <option value="BIKE">Bike / Two Wheeler (₹4.50/KM)</option>
                            <option value="CAR">Car / Four Wheeler (₹9.00/KM)</option>
                            <option value="PUBLIC_TRANSPORT">Public Transport (₹2.50/KM)</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-[0.74rem] font-semibold mb-1 text-muted">
                            Conveyance Rate (₹ / KM)
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.25"
                            disabled={formData.vehicle_type === 'NONE'}
                            value={formData.conveyance_rate_per_km ?? (formData.vehicle_type === 'NONE' ? 0 : 4.50)}
                            onChange={e => handleChange('conveyance_rate_per_km', Number(e.target.value))}
                            className={`crm-saas-input border border-solid border-line-strong w-full py-2 px-2.5 text-[0.8rem] tabular-nums box-border ${
                              formData.vehicle_type === 'NONE' ? 'bg-raised text-muted cursor-not-allowed opacity-75' : ''
                            }`}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Step 3: Reporting & HOD */}
            {activeStep === 'reporting' && (
              <div className="flex flex-col gap-5">
                <p className="m-0 text-[0.82rem] text-muted">
                  Assign organizational reporting hierarchy. This links Smart Attendance punch approvals, delegation task routing, and lead assignment.
                </p>

                <div className="flex flex-col gap-4">
                  <div>
                    <label className="block text-[0.78rem] font-semibold mb-1.5 text-ink">
                      Primary Reporting Manager (Daily Work / Tasks)
                    </label>
                    <SearchableEmployeeSelect
                      employees={effectiveEmployees}
                      selectedEmail={formData.primary_reporting_person}
                      onSelect={(employee) => handleChange('primary_reporting_person', getReportingEmail(employee, effectiveEmployees))}
                      placeholder="Select Primary Reporting Manager..."
                      allowAllStaff={false}
                    />
                  </div>

                  <div>
                    <label className="block text-[0.78rem] font-semibold mb-1.5 text-ink">
                      Secondary Reporting Manager (Backup / Operational)
                    </label>
                    <SearchableEmployeeSelect
                      employees={effectiveEmployees}
                      selectedEmail={formData.secondary_reporting_person}
                      onSelect={(employee) => handleChange('secondary_reporting_person', getReportingEmail(employee, effectiveEmployees))}
                      placeholder="Select Secondary Manager (Optional)..."
                      allowAllStaff={false}
                    />
                  </div>

                  <div>
                    <label className="block text-[0.78rem] font-semibold mb-1.5 text-ink">
                      Head of Department (HOD) - For Attendance & Leave Approvals
                    </label>
                    <SearchableEmployeeSelect
                      employees={effectiveEmployees}
                      selectedEmail={formData.hod_person}
                      onSelect={(employee) => handleChange('hod_person', getReportingEmail(employee, effectiveEmployees))}
                      placeholder="Select Department HOD..."
                      allowAllStaff={false}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Step 4: Login Credentials (Only for Add Mode) */}
            {!isEdit && activeStep === 'auth' && (
              <div className="flex flex-col gap-5">
                <div className="flex flex-col gap-4">
                  <div>
                    <label className="block text-[0.78rem] font-semibold mb-1.5 text-ink">
                      Initial Password * (Minimum 6 characters)
                    </label>
                    <div className="relative">
                      <Key size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required={!isEdit}
                        value={formData.password}
                        onChange={e => handleChange('password', e.target.value)}
                        placeholder="Set user password"
                        className="crm-saas-input border border-solid border-line-strong w-full py-2.5 pr-10 pl-9 text-[0.85rem] box-border"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1 flex items-center justify-center rounded-md transition-colors"
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 mt-2">
                    <input
                      type="checkbox"
                      id="selfResetCheck"
                      checked={formData.can_self_reset_password}
                      onChange={e => handleChange('can_self_reset_password', e.target.checked)}
                      className="border-0 cursor-pointer w-4 h-4 accent-accent"
                    />
                    <label htmlFor="selfResetCheck" className="text-[0.82rem] text-ink cursor-pointer">
                      Allow employee to change or reset their own password
                    </label>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="px-7 py-4 border-0 border-t border-solid border-line bg-surface flex justify-between items-center shrink-0 gap-3 flex-wrap">
            <button
              type="button"
              onClick={onClose}
              className="crm-saas-btn-secondary border border-solid border-line-strong px-5 py-2 cursor-pointer text-[0.82rem]"
            >
              Cancel
            </button>

            <div className="flex gap-2.5 items-center flex-wrap">
              {!isEdit && (
                <button
                  type="button"
                  onClick={handleDraftClick}
                  disabled={saving || (!formData.emp_name.trim() && !formData.email.trim() && !formData.emp_id.trim())}
                  className="crm-saas-btn-secondary border border-solid border-line-strong bg-raised px-4 py-2 text-[0.82rem] inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <FileText size={15} />
                  {saving ? 'Saving Draft...' : 'Save Draft'}
                </button>
              )}

              {activeStep !== 'personal' && (
                <button
                  type="button"
                  onClick={() => {
                    if (activeStep === 'job') setActiveStep('personal');
                    else if (activeStep === 'reporting') setActiveStep('job');
                    else if (activeStep === 'auth') setActiveStep('reporting');
                  }}
                  className="crm-saas-btn-secondary border border-solid border-line-strong px-4 py-2 cursor-pointer text-[0.82rem]"
                >
                  Previous
                </button>
              )}

              {activeStep !== (!isEdit ? 'auth' : 'reporting') ? (
                <button
                  type="button"
                  onClick={() => {
                    if (activeStep === 'personal') setActiveStep('job');
                    else if (activeStep === 'job') setActiveStep('reporting');
                    else if (activeStep === 'reporting' && !isEdit) setActiveStep('auth');
                  }}
                  className="crm-saas-btn-primary border-0 px-5 py-2 cursor-pointer text-[0.82rem]"
                >
                  Next Step
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={saving}
                  className="crm-saas-btn-primary border-0 px-6 py-2 text-[0.82rem] inline-flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {saving ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
                  {isEdit ? 'Save Changes' : 'Create User'}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
