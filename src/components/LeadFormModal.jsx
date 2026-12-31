'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createClient } from '@/utils/supabase/client';
import { INDIAN_STATES, getDistrictsForState } from '@/constants/indianLocations';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import { getLocationMasterHierarchyCentral } from '@/app/actions/centralLocationMaster';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import LocationNameSelect from '@/components/SalesTargets/LocationNameSelect';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

// 🔍 Searchable & Selectable Assignee Dropdown
function SearchableAssignToDropdown({ value, onChange, teamMembers, disabled }) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const dropdownRef = useRef(null);

  const activeMembers = useMemo(() => {
    const list = (teamMembers || []).filter(m => {
      if (!m.emp_name) return false;
      if (value && (m.user_id === value || m.id === value)) return true;
      const status = String(m.emp_status || m.status || 'Active').toLowerCase().trim();
      if (['inactive', 'terminated', 'resigned', 'trash', 'draft'].includes(status)) return false;
      if (m.is_approved === false) return false;
      if (m.role === 'customer') return false;
      return true;
    });
    return [...list].sort((a, b) => {
      const nameA = (a.emp_name || a.email || '').toLowerCase();
      const nameB = (b.emp_name || b.email || '').toLowerCase();
      return nameA.localeCompare(nameB);
    });
  }, [teamMembers, value]);

  const selectedMember = useMemo(() => {
    if (!value) return null;
    return activeMembers.find(m => (m.user_id === value || m.id === value));
  }, [value, activeMembers]);

  const selectedDisplayLabel = useMemo(() => {
    if (!value) return 'Unassigned (Open Lead Pool)';
    if (selectedMember) {
      return `${selectedMember.emp_name}${selectedMember.emp_department ? ` (${selectedMember.emp_department})` : ''}`;
    }
    return value;
  }, [value, selectedMember]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsOpen(false);
        setSearch('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredMembers = useMemo(() => {
    if (!search.trim()) return activeMembers;
    const term = search.toLowerCase().trim();
    return activeMembers.filter(m =>
      (m.emp_name && m.emp_name.toLowerCase().includes(term)) ||
      (m.email && m.email.toLowerCase().includes(term)) ||
      (m.emp_department && m.emp_department.toLowerCase().includes(term))
    );
  }, [search, activeMembers]);

  return (
    <div ref={dropdownRef} className="relative w-full">
      <div
        onClick={() => {
          if (!disabled) setIsOpen(!isOpen);
        }}
        className={`crm-saas-input box-border flex min-h-[38px] items-center justify-between rounded-lg px-3.5 py-2 text-[0.85rem] ${
          disabled ? 'cursor-not-allowed bg-raised' : 'cursor-pointer bg-surface'
        } ${value ? 'text-ink' : 'text-muted'}`}
      >
        <span className={`truncate ${value ? 'font-semibold' : 'font-normal'}`}>
          {selectedDisplayLabel}
        </span>
        <span className="ml-2 text-xs text-muted">
          {isOpen ? '▲' : '▼'}
        </span>
      </div>

      {isOpen && (
        <div className="crm-saas-card absolute left-0 right-0 top-[calc(100%+4px)] z-[9999] flex max-h-[260px] flex-col overflow-hidden rounded-lg border-line shadow-xl">
          {/* Search Input inside Dropdown */}
          <div className="border-0 border-b border-solid border-line bg-raised p-2">
            <input
              type="text"
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="🔍 Search agent by name or dept..."
              onClick={(e) => e.stopPropagation()}
              className="crm-saas-input box-border w-full rounded-md px-2.5 py-1.5 text-[0.82rem]"
            />
          </div>

          <div className="max-h-[200px] flex-1 overflow-y-auto">
            {/* Unassigned / Open Pool Option */}
            <div
              onClick={() => {
                onChange('');
                setIsOpen(false);
                setSearch('');
              }}
              className={`flex cursor-pointer items-center justify-between border-0 border-b border-solid border-line px-3.5 py-2 text-[0.82rem] transition-colors hover:bg-raised ${
                !value ? 'bg-accent/10 font-semibold text-accent' : 'bg-transparent font-normal text-muted'
              }`}
            >
              <span>⚪ Unassigned (Open Lead Pool)</span>
              {!value && <span>✓</span>}
            </div>

            {/* Filtered Members List */}
            {filteredMembers.length === 0 ? (
              <div className="p-3 text-center text-[0.8rem] text-muted">
                No matching team members found
              </div>
            ) : (
              filteredMembers.map(m => {
                const id = m.user_id || m.id;
                const isSelected = value === id;
                return (
                  <div
                    key={id}
                    onClick={() => {
                      onChange(id);
                      setIsOpen(false);
                      setSearch('');
                    }}
                    className={`flex cursor-pointer items-center justify-between gap-2 px-3.5 py-2 text-[0.82rem] transition-colors ${
                      isSelected ? 'bg-accent/10 font-semibold text-accent' : 'bg-transparent font-normal text-ink hover:bg-raised'
                    }`}
                  >
                    <div className="flex flex-col">
                      <span>{m.emp_name || m.email}</span>
                      {m.emp_department && (
                        <span className="text-[0.72rem] text-muted">
                          {m.emp_department}
                        </span>
                      )}
                    </div>
                    {isSelected && <span className="text-accent">✓</span>}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function LeadFormModal({
    leadWorkspace = false,
  isOpen, 
  onClose,
  userName = '',
  userId = '',
  userRole = '',
  userCompany = '',
  fieldForceTenantId = '',
  teamMembers = [],
  onLeadAdded = null
}) {
  const supabase = useMemo(() => createClient(), []);

  // Determine current active workspace company
  const activeCompany = useMemo(() => {
    if (userCompany && userCompany.trim() !== '' && userCompany.toLowerCase() !== 'all') {
      return userCompany;
    }
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('crm_user_company');
        if (stored && stored.toLowerCase() !== 'all') return stored;
      } catch (e) {}
    }
    return 'NSMLR';
  }, [userCompany]);

  const [availableBranches, setAvailableBranches] = useState([]);
  useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;
    getTenantBranches(activeCompany || 'New Swan Group')
      .then(res => {
        if (isMounted && res?.success && Array.isArray(res.branches)) {
          setAvailableBranches(res.branches.filter(b => b.is_active !== false));
        }
      })
      .catch(() => {});
    return () => { isMounted = false; };
  }, [isOpen, activeCompany]);

  const activeUserName = useMemo(() => {
    if (userName && userName.trim() !== '') return userName;
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('crm_user_name');
        if (stored) return stored;
      } catch (e) {}
    }
    return 'Staff';
  }, [userName]);

  // Determine default assignee ID for logged-in user
  const defaultAssigneeId = useMemo(() => {
    if (!teamMembers || teamMembers.length === 0) return '';
    // 1. Match by userId
    if (userId) {
      const match = teamMembers.find(m => (m.user_id === userId || m.id === userId));
      if (match) return match.user_id || match.id;
    }
    // 2. Match by userName
    if (activeUserName && activeUserName.trim() !== '') {
      const match = teamMembers.find(m => 
        (m.emp_name && m.emp_name.toLowerCase().trim() === activeUserName.toLowerCase().trim()) ||
        (m.email && m.email.toLowerCase().trim() === activeUserName.toLowerCase().trim())
      );
      if (match) return match.user_id || match.id;
    }
    // 3. Match from localStorage
    if (typeof window !== 'undefined') {
      try {
        const storedUid = localStorage.getItem('crm_user_id');
        const storedName = localStorage.getItem('crm_user_name');
        if (storedUid) {
          const match = teamMembers.find(m => (m.user_id === storedUid || m.id === storedUid));
          if (match) return match.user_id || match.id;
        }
        if (storedName) {
          const match = teamMembers.find(m => 
            (m.emp_name && m.emp_name.toLowerCase().trim() === storedName.toLowerCase().trim())
          );
          if (match) return match.user_id || match.id;
        }
      } catch (e) {}
    }
    return '';
  }, [teamMembers, userId, activeUserName]);

  const [fieldLocations, setFieldLocations] = useState(null);
  const [fieldBusinessTypes, setFieldBusinessTypes] = useState(null);
  useEffect(() => {
    if (!isOpen || !fieldForceTenantId) return;
    let active = true;
    getLocationMasterHierarchyCentral()
      .then(result => { if (active) setFieldLocations(result); })
      .catch(() => { if (active) setFieldLocations({ states: [], stateDistrictMap: {} }); });
    return () => { active = false; };
  }, [isOpen, fieldForceTenantId]);

  const [sources, setSources] = useState([
    'Website', 'Facebook', 'Google Ads', 'IndiaMART', 'TradeIndia', 
    'WhatsApp', 'Phone Call', 'Field Visit', 'Dealer Reference', 
    'Customer Reference', 'Exhibition', 'Other'
  ]);
  const [priorities, setPriorities] = useState([
    'LP00: None', 'LP01: Immediate', 'LP02: High', 'LP03: Medium', 
    'LP04: Low', 'LP05: Cold', 'LP06: Disqualified', 'LP07: Irrelevant', 
    'LP08: Invalid', 'LP09: Spam', 'LP10: Archive', 'LP11: Competitor Dealer', 'LP12: Competitor Distributor'
  ]);
  const [stages, setStages] = useState([
    { name: '01 - New Stage', substages: ['New Lead', 'Assigned', 'Contact Pending'] },
    { name: '02 - Contact Stage', substages: ['Contacted', 'Wrong Number', 'Call not connected', 'No Response', 'ReSchedule'] }
  ]);

  useEffect(() => {
    let isMounted = true;
    const loadConfig = () => {
      const saved = localStorage.getItem('crm_config');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (fieldForceTenantId && parsed.company === userCompany && Array.isArray(parsed.businessTypes) && parsed.businessTypes.length) {
            setFieldBusinessTypes(parsed.businessTypes);
          }
          if (parsed.sources && Array.isArray(parsed.sources)) setSources(parsed.sources);
          if (parsed.priorities && Array.isArray(parsed.priorities)) setPriorities(parsed.priorities);
          if (parsed.stages && parsed.stages.length > 0 && typeof parsed.stages[0] === 'object' && parsed.stages[0].substages) {
            setStages(parsed.stages);
          }
        } catch (e) { console.error(e); }
      }
    };
    
    if (isOpen) {
      loadConfig();
      // Tenant-aware background sync so all new lead sources display immediately
      const crmUrl = fieldForceTenantId
        ? '/api/settings/crm-config?' + new URLSearchParams({ company: userCompany, tenantId: fieldForceTenantId, fieldForceRegistration: '1' })
        : `/api/settings/crm-config${userCompany ? `?company=${encodeURIComponent(userCompany)}` : ''}`;
      fetch(crmUrl)
        .then(res => res.json())
        .then(data => {
          if (!isMounted || !data?.config) return;
          const cfg = data.config;
          if (fieldForceTenantId && Array.isArray(cfg.businessTypes) && cfg.businessTypes.length) {
            setFieldBusinessTypes(cfg.businessTypes);
          }
          if (Array.isArray(cfg.sources) && cfg.sources.length > 0) setSources(cfg.sources);
          if (Array.isArray(cfg.priorities) && cfg.priorities.length > 0) setPriorities(cfg.priorities);
          if (Array.isArray(cfg.stages) && cfg.stages.length > 0) setStages(cfg.stages);
        })
        .catch(() => {});
    }
    
    window.addEventListener('crm_config_updated', loadConfig);
    return () => {
      isMounted = false;
      window.removeEventListener('crm_config_updated', loadConfig);
    };
  }, [isOpen, userCompany, fieldForceTenantId]);

  const [formData, setFormData] = useState({
    // Organization & Scope
    our_company: 'NSMLR',
    assigned_to: '',
    
    // Lead Source & Priority
    source: '',
    source_name: '',
    priority: 'LP03: Medium',
    status: '1;01>New Stage>New Lead',
    
    // Business Details
    company: '',
    business_type: '',
    business_contact_1: '',
    business_email_1: '',
    
    // Contact Person Details
    name: '',
    phone: '',
    email: '',
    
    // Location Details
    state_name: '',
    district_name: '',
    city_name: '',
    sales_target_location_id: '',
    pin_code: '',
    address: '',
    
    // Metadata
    entry_by: '',
    created_by: '',
    lead_date: ''
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successLead, setSuccessLead] = useState(null); // When set, renders the success popup with Lead ID!
  const [copied, setCopied] = useState(false);
  const [duplicateInfo, setDuplicateInfo] = useState(null);
  const [isCheckingDuplicate, setIsCheckingDuplicate] = useState(false);

  // Sync initial state when modal opens
  useEffect(() => {
    if (isOpen) {
      const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
      setFormData(prev => ({
        ...prev,
        our_company: activeCompany || 'NSMLR',
        assigned_to: defaultAssigneeId || '',
        entry_by: activeUserName,
        created_by: activeUserName,
        lead_date: todayIST
      }));
      setSuccessLead(null);
      setCopied(false);
      setDuplicateInfo(null);
      setIsCheckingDuplicate(false);
    }
  }, [isOpen, activeCompany, activeUserName, defaultAssigneeId]);

  // Real-time phone duplication check across Contact & Business phone numbers
  useEffect(() => {
    if (!isOpen) return;

    const phone1 = (formData.phone || '').trim();
    const phone2 = (formData.business_contact_1 || '').trim();

    const normalizePhone = (num) => {
      if (!num) return '';
      const digits = String(num).replace(/\D/g, '');
      return digits.length >= 10 ? digits.slice(-10) : digits;
    };

    const norm1 = normalizePhone(phone1);
    const norm2 = normalizePhone(phone2);

    const enteredNumbers = [];
    if (norm1 && norm1.length >= 10) enteredNumbers.push({ label: 'Contact Mobile Number', val: phone1, normVal: norm1 });
    if (norm2 && norm2.length >= 10 && norm2 !== norm1) enteredNumbers.push({ label: 'Business Contact Number', val: phone2, normVal: norm2 });

    if (enteredNumbers.length === 0) {
      setDuplicateInfo(null);
      setIsCheckingDuplicate(false);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        setIsCheckingDuplicate(true);
        const filters = [];
        const contactColumns = [
          'phone', 'business_contact_1', 'business_contact_2', 'business_alt_1',
          'cp1_mobile_1', 'cp1_mobile_2', 'cp2_mobile_1', 'cp3_mobile_1'
        ];

        enteredNumbers.forEach(({ val, normVal }) => {
          contactColumns.forEach(col => {
            filters.push(`${col}.ilike.%${normVal}%`);
            if (val && val !== normVal) {
              filters.push(`${col}.eq.${val}`);
            }
          });
        });

        const { data, error } = await supabase
          .from('leads')
          .select(['id', 'lead_ref_id', 'name', 'company', 'status', 'created_at', 'created_by', 'entry_by', 'assigned_to', ...contactColumns].join(', '))
          .is('registration_deleted_at', null)
          .or(filters.join(','))
          .limit(10);

        const enteredSet = new Set(enteredNumbers.map(e => e.normVal));
        const verifiedMatches = (data || []).filter(row => {
          if (!row || row.status === 'DRAFT') return false;
          return contactColumns.some(col => {
            if (!row[col]) return false;
            return String(row[col]).split(/[,;/|]+/).some(part => enteredSet.has(normalizePhone(part)));
          });
        });

        if (!error && verifiedMatches.length > 0) {
          const match = verifiedMatches[0];
          setDuplicateInfo({
            id: match.id,
            lead_ref_id: match.lead_ref_id || match.id,
            name: match.name,
            company: match.company,
            status: match.status,
            created_by: match.created_by || match.entry_by || 'Staff',
            entry_by: match.entry_by || 'Staff',
            assigned_to: match.assigned_to,
            matchedNumber: enteredNumbers[0]?.val || ''
          });
        } else {
          setDuplicateInfo(null);
        }
        setIsCheckingDuplicate(false);
      } catch (err) {
        console.warn('Duplicate check note:', err);
        setIsCheckingDuplicate(false);
      }
    }, 180);

    return () => clearTimeout(timer);
  }, [isOpen, formData.phone, formData.business_contact_1, supabase]);

  const stateOptions = fieldForceTenantId ? (fieldLocations?.states || []) : INDIAN_STATES;
  const districtsList = useMemo(() => {
    if (!formData.state_name) return [];
    if (fieldForceTenantId) return fieldLocations?.stateDistrictMap?.[formData.state_name] || [];
    return getDistrictsForState(formData.state_name) || [];
  }, [formData.state_name, fieldForceTenantId, fieldLocations]);

  if (!isOpen) return null;

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleResetForm = () => {
    const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    setFormData({
      our_company: activeCompany || 'NSMLR',
      assigned_to: defaultAssigneeId || '',
      source: '',
      source_name: '',
      priority: 'LP03: Medium',
      status: '1;01>New Stage>New Lead',
      company: '',
      business_type: '',
      business_contact_1: '',
      business_email_1: '',
      name: '',
      phone: '',
      email: '',
      state_name: '',
      district_name: '',
      city_name: '',
      sales_target_location_id: '',
      pin_code: '',
      address: '',
      entry_by: activeUserName,
      created_by: activeUserName,
      lead_date: todayIST
    });
    setSuccessLead(null);
    setCopied(false);
    setDuplicateInfo(null);
    setIsCheckingDuplicate(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.name?.trim() && !formData.company?.trim()) {
      alert('Please enter at least Contact Person Name or Business Name.');
      return;
    }

    const isAdminModalUser = ['admin', 'super_admin', 'superadmin', 'master_admin', 'masteradmin', 'tenant_admin'].includes(String(userRole || '').toLowerCase().trim());

    // Awaited fresh duplicate check right on submit to eliminate debounce races
    let activeDup = duplicateInfo;
    if (!activeDup && typeof supabase?.from === 'function') {
      const clean10 = (v) => {
        const d = String(v || '').replace(/\D/g, '');
        return d.length >= 10 ? d.slice(-10) : '';
      };
      const n1 = clean10(formData.phone);
      const n2 = clean10(formData.business_contact_1);
      const nums = [n1, n2].filter(Boolean);
      if (nums.length > 0) {
        try {
          const cols = ['phone', 'business_contact_1', 'business_contact_2', 'business_alt_1', 'cp1_mobile_1', 'cp1_mobile_2', 'cp2_mobile_1', 'cp3_mobile_1'];
          const orList = nums.flatMap(n => cols.map(c => `${c}.ilike.%${n}%`));
          const { data: rows } = await supabase
            .from('leads')
            .select(['id', 'lead_ref_id', 'name', 'company', 'status', 'created_by', 'entry_by', 'assigned_to', ...cols].join(', '))
            .is('registration_deleted_at', null)
            .or(orList.join(','))
            .limit(10);
          const hit = (rows || []).find(r => r && r.status !== 'DRAFT' && cols.some(c => r[c] && String(r[c]).split(/[,;/|]+/).some(p => nums.includes(clean10(p)))));
          if (hit) {
            activeDup = {
              id: hit.id,
              lead_ref_id: hit.lead_ref_id || hit.id,
              name: hit.name,
              company: hit.company,
              status: hit.status,
              created_by: hit.created_by || hit.entry_by || 'Staff',
              assigned_to: hit.assigned_to,
              matchedNumber: formData.phone?.trim() || formData.business_contact_1?.trim() || ''
            };
            setDuplicateInfo(activeDup);
          }
        } catch (_) {}
      }
    }

    // Duplicate Lead Block / Admin Override Guard
    if (activeDup) {
      const msg =
        `⚠️ Duplicate Lead Alert!\n\nA lead with matching phone number (${activeDup.matchedNumber}) is already registered in CRM:\n\n` +
        `  • Lead ID: #${activeDup.lead_ref_id}\n` +
        `  • Business Name: ${activeDup.company || 'N/A'}\n` +
        `  • Contact Person: ${activeDup.name || 'N/A'}\n` +
        `  • Current Status: ${activeDup.status || 'Active'}\n` +
        `  • Assigned Agent: ${getAssigneeLabel(activeDup.assigned_to)}\n` +
        `  • Created By: ${activeDup.created_by}`;
      if (!isAdminModalUser) {
        alert(`${msg}\n\nDuplicate lead entry is blocked. Please update the existing lead instead.`);
        return;
      }
      const proceed = await crmConfirm(`${msg}\n\n[Admin Override] Do you still want to register this duplicate lead?`);
      if (!proceed) return;
    }

    setIsSubmitting(true);
    
    try {
      const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
      const nowIso = new Date().toISOString();
      const cleanSinglePhone = (v) => {
        const t = String(v || '').trim();
        if (!t) return '';
        const d = t.replace(/\D/g, '');
        if (d.length === 10) return d;
        if (d.length === 11 && d.startsWith('0')) return d.slice(1);
        if (d.length === 12 && d.startsWith('91')) return d.slice(2);
        return t;
      };
      
      const payload = {
        ...formData,
        name: formData.name?.trim() || formData.company?.trim() || 'New Lead',
        company: formData.company?.trim() || '',
        phone: cleanSinglePhone(formData.phone),
        business_contact_1: cleanSinglePhone(formData.business_contact_1),
        business_email_1: formData.business_email_1?.trim() || '',
        email: formData.email?.trim() || '',
        pin_code: formData.pin_code?.trim() || '',
        address: formData.address?.trim() || '',
        sales_target_location_id: formData.sales_target_location_id || null,
        our_company: formData.our_company || activeCompany || 'NSMLR',
        entry_by: activeUserName,
        created_by: activeUserName,
        assigned_to: formData.assigned_to ? formData.assigned_to : null,
        lead_date: formData.lead_date || todayIST,
        created_at: nowIso,
        updated_at: nowIso
      };

      let data = null;
      let error = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const res = await supabase
          .from('leads')
          .insert([payload])
          .select();
        if (!res.error) {
          data = res.data;
          error = null;
          break;
        }
        const colMatch = res.error.message && res.error.message.match(/Could not find the '([^']+)' column/i);
        if (colMatch && colMatch[1] && payload[colMatch[1]] !== undefined) {
          delete payload[colMatch[1]];
          error = res.error;
        } else {
          error = res.error;
          break;
        }
      }
        
      if (error) {
        throw error;
      }
      
      let savedLead = data && data[0] ? data[0] : null;
      
      if (savedLead) {
        // Generate stable formatted lead_ref_id
        if (!savedLead.lead_ref_id) {
          try {
            const { count } = await supabase.from('leads').select('*', { count: 'exact', head: true });
            const dateStr = todayIST.replace(/-/g, '');
            const seq = String(count || 1).padStart(7, '0');
            const newFormattedId = dateStr + seq;
            const { data: updatedData } = await supabase
              .from('leads')
              .update({ lead_ref_id: newFormattedId })
              .eq('id', savedLead.id)
              .select();
            if (updatedData && updatedData[0]) {
              savedLead = updatedData[0];
            } else {
              savedLead.lead_ref_id = newFormattedId;
            }
          } catch (refErr) {
            console.warn('Ref ID generation note:', refErr);
          }
        }
        
        // Log initial registration note
        try {
          await supabase.from('lead_notes').insert([{
            lead_id: savedLead.id,
            note_text: `Lead registered via Instant Lead Registration by ${activeUserName}` + (savedLead.assigned_to ? ` (Assigned to ${savedLead.assigned_to})` : ''),
            created_by: activeUserName
          }]);
        } catch (noteErr) {
          console.warn('Could not insert initial lead note:', noteErr);
        }

        // Inform parent table so user sees lead immediately at the top
        if (onLeadAdded) {
          onLeadAdded(savedLead);
        }

        // 🌟 Show Success Popup with Lead ID!
        setSuccessLead(savedLead);
      }

      setIsSubmitting(false);
    } catch (err) {
      setIsSubmitting(false);
      alert('Error registering lead: ' + (err.message || 'Unknown error'));
    }
  };

  const getAssigneeLabel = (assignedId) => {
    if (!assignedId) return 'Unassigned (Open Lead Pool)';
    const m = (teamMembers || []).find(tm => tm.user_id === assignedId || tm.id === assignedId);
    return m ? `${m.emp_name}${m.emp_department ? ` (${m.emp_department})` : ''}` : assignedId;
  };

  const inputClass = 'crm-saas-input box-border w-full min-w-0 rounded-lg px-3.5 py-2.5 text-[0.85rem]';
  const labelClass = 'mb-1 flex items-center gap-1.5 text-[0.8rem] font-semibold text-muted';
  const sectionHeadingClass = 'mb-3 mt-2 flex items-center gap-1.5 border-0 border-b border-solid border-line pb-1.5 text-xs font-bold uppercase tracking-wider text-accent';

  const inputStyle = {
    width: '100%',
    boxSizing: 'border-box',
    minWidth: 0,
    padding: '0.625rem 0.85rem',
    borderRadius: '7px',
    border: '1.5px solid var(--border-light, #e2e8f0)',
    backgroundColor: 'var(--bg-surface, #ffffff)',
    color: 'var(--text-primary, #1e293b)',
    fontSize: '0.85rem',
    outline: 'none',
    transition: 'border-color 0.15s ease, box-shadow 0.15s ease'
  };

  return (
    <div data-lead-editor={leadWorkspace || undefined} className="crm-saas-modal-backdrop box-border z-[1050]">
      <div
        className={`card crm-saas-modal flex max-h-[90vh] w-full flex-col overflow-hidden transition-[max-width] duration-200 ${
          successLead ? 'max-w-[520px]' : 'max-w-[740px]'
        }`}
      >
        {/* ================= SUCCESS VIEW POPUP (Lead ID Display) ================= */}
        {successLead ? (
          <div className="px-7 py-8 text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/15 text-[2rem] text-emerald-600 dark:text-emerald-400 shadow-lg">
              ✓
            </div>

            <h3 className="m-0 mb-1.5 text-[1.3rem] font-bold text-ink">
              Lead Registered Successfully!
            </h3>
            <p className="m-0 mb-5 text-[0.85rem] text-muted">
              The lead has been recorded and placed at the top of your CRM pipeline.
            </p>

            {/* Generated Lead ID Card with 1-Click Copy */}
            <div className="mx-auto mb-5 flex items-center justify-between gap-3 rounded-xl border border-solid border-accent/30 bg-accent/10 px-4 py-3.5 text-left">
              <div>
                <div className="text-[0.7rem] font-bold uppercase tracking-wider text-accent">
                  Generated Lead ID
                </div>
                <div className="font-mono text-[1.35rem] font-extrabold tracking-wide text-ink tabular-nums">
                  #{successLead.lead_ref_id || successLead.id}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(String(successLead.lead_ref_id || successLead.id));
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className={`flex cursor-pointer items-center gap-1.5 rounded-lg border border-solid px-3 py-2 text-[0.82rem] font-semibold transition-all duration-150 ${
                  copied
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-line-strong bg-surface text-ink hover:bg-raised'
                }`}
                title="Copy Lead ID to clipboard"
              >
                {copied ? '✓ Copied' : '📋 Copy ID'}
              </button>
            </div>

            {/* Summary Grid */}
            <div className="mb-6 grid grid-cols-2 gap-2.5 rounded-lg border border-solid border-line bg-raised p-3.5 text-left text-[0.82rem]">
              <div>
                <span className="block text-[0.72rem] text-muted">Contact Person</span>
                <strong className="text-ink">{successLead.name || '—'}</strong>
              </div>

              <div>
                <span className="block text-[0.72rem] text-muted">Business Name</span>
                <strong className="text-ink">{successLead.company || '—'}</strong>
              </div>

              <div>
                <span className="block text-[0.72rem] text-muted">Assigned Agent</span>
                <strong className="text-accent">
                  {getAssigneeLabel(successLead.assigned_to)}
                </strong>
              </div>

              <div>
                <span className="block text-[0.72rem] text-muted">Lead Status</span>
                <strong className="text-ink">
                  {successLead.status?.includes('>') ? successLead.status.split('>').pop() : successLead.status}
                </strong>
              </div>
            </div>

            {/* Success Actions */}
            <div className="flex justify-center gap-3">
              <button
                type="button"
                onClick={handleResetForm}
                className="crm-saas-btn-secondary cursor-pointer rounded-lg px-5 py-2.5 text-[0.85rem] font-semibold"
              >
                + Add Another Lead
              </button>

              <button
                type="button"
                className="btn-primary crm-saas-btn-primary cursor-pointer rounded-lg px-6 py-2.5 text-[0.85rem] font-semibold"
                onClick={onClose}
              >
                Done / View Table
              </button>
            </div>
          </div>
        ) : (
          /* ================= MAIN REGISTRATION FORM ================= */
          <>
            {/* Header */}
            <div className="flex items-center justify-between border-0 border-b border-solid border-line bg-surface px-6 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-[1.15rem] text-accent">
                  ⚡
                </div>
                <div>
                  <h3 className="m-0 text-[1.15rem] font-bold text-ink">
                    Instant Lead Registration
                  </h3>
                  <p className="m-0 mt-0.5 text-[0.78rem] text-muted">
                    Capture and register a new lead directly into your CRM workspace
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className={`flex h-8 w-8 items-center justify-center rounded-md border-0 bg-transparent text-[1.4rem] text-muted transition-colors hover:bg-raised hover:text-ink ${
                  isSubmitting ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                }`}
                title="Close"
              >
                &times;
              </button>
            </div>

            {/* Scrollable Form Body */}
            <form
              onSubmit={handleSubmit}
              className="box-border flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden px-6 py-5"
            >
              {/* ⚠️ Real-time Duplicate Lead Warning Alert Banner */}
              {duplicateInfo && (
                <div className="flex items-start gap-3.5 rounded-xl border border-solid border-rose-500/40 bg-rose-500/10 px-4 py-3.5">
                  <div className="text-[1.35rem] leading-none">⚠️</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[0.88rem] font-bold text-rose-700 dark:text-rose-300">
                        Duplicate Lead Alert!
                      </span>
                      <span className="rounded bg-rose-500/20 px-2 py-0.5 font-mono text-[0.78rem] font-bold text-rose-800 dark:text-rose-200 tabular-nums">
                        #{duplicateInfo.lead_ref_id}
                      </span>
                    </div>
                    <p className="m-0 mb-2 mt-1.5 text-[0.82rem] leading-[1.4] text-rose-800 dark:text-rose-200">
                      A lead with mobile number <code className="tabular-nums">{duplicateInfo.matchedNumber}</code> is already registered as <strong>{duplicateInfo.company || duplicateInfo.name || 'Unnamed Lead'}</strong> with Status: <strong>{duplicateInfo.status?.split('>')?.pop() || duplicateInfo.status || 'Active'}</strong>.
                    </p>
                    <div className="flex flex-wrap gap-2 text-[0.76rem]">
                      <span className="rounded border border-solid border-rose-500/30 bg-surface px-2 py-0.5 text-rose-700 dark:text-rose-300">
                        👤 <strong>Created By:</strong> {duplicateInfo.created_by}
                      </span>
                      <span className="rounded border border-solid border-rose-500/30 bg-surface px-2 py-0.5 text-rose-700 dark:text-rose-300">
                        🎯 <strong>Assigned To:</strong> {getAssigneeLabel(duplicateInfo.assigned_to)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {isCheckingDuplicate && !duplicateInfo && (
                <div className="flex items-center gap-1.5 pl-0.5 text-[0.78rem] text-accent">
                  <span className="inline-block h-2.5 w-2.5 animate-spin rounded-full border-2 border-solid border-accent border-t-transparent"></span>
                  Checking for duplicate mobile numbers in database...
                </div>
              )}

              {/* Section 1: Scope & Assignment */}
              <div>
                <div className={sectionHeadingClass}>
                  🏢 <span>Scope & Assignment</span>
                </div>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-3.5">
                  <div className="min-w-0">
                    <UniversalBranchSelect
                      label="Our Company / Branch"
                      value={formData.our_company}
                      onChange={(val) => setFormData(prev => ({ ...prev, our_company: val }))}
                      branches={availableBranches}
                      placeholder="Select Company / Branch"
                      triggerStyle={{
                        borderRadius: '6px',
                        border: '1px solid var(--border-light, #cbd5e1)',
                        padding: '0.5rem 0.75rem',
                        minHeight: '38px',
                        fontSize: '0.86rem'
                      }}
                    />
                  </div>

                  {/* 🔍 Searchable Assign To Dropdown with Logged-in User Default */}
                  <div className="min-w-0">
                    <label className={labelClass}>
                      Assign To (Agent)
                      {defaultAssigneeId && formData.assigned_to === defaultAssigneeId && (
                        <span className="ml-auto rounded bg-accent/10 px-1.5 py-0.5 text-[0.7rem] font-semibold text-accent">
                          Default: You
                        </span>
                      )}
                    </label>
                    <SearchableAssignToDropdown
                      value={formData.assigned_to}
                      onChange={(newVal) => setFormData(prev => ({ ...prev, assigned_to: newVal }))}
                      teamMembers={teamMembers}
                      disabled={isSubmitting}
                    />
                  </div>
                </div>
              </div>

              {/* Section 2: Lead Source & Pipeline Status */}
              <div>
                <div className={sectionHeadingClass}>
                  📌 <span>Lead Source & Status</span>
                </div>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-3.5">
                  <div className="min-w-0">
                    <label className={labelClass}>Lead Source</label>
                    <select name="source" value={formData.source} onChange={handleChange} className={inputClass}>
                      <option value="">Select Lead Source</option>
                      {sources.map(src => (
                        <option key={src} value={src}>{src}</option>
                      ))}
                    </select>
                  </div>

                  <div className="min-w-0">
                    <label className={labelClass}>Source Name</label>
                    <input
                      type="text"
                      name="source_name"
                      value={formData.source_name}
                      onChange={handleChange}
                      placeholder="e.g. Website, Campaign, Referral"
                      className={inputClass}
                    />
                  </div>

                  <div className="min-w-0">
                    <label className={labelClass}>Lead Status</label>
                    <select name="status" value={formData.status} onChange={handleChange} className={inputClass}>
                      {stages.map((stageObj, i) => {
                        const stageNum = i + 1;
                        const cleanStageName = stageObj.name.replace(/^\d+\s*-\s*/, '');
                        return (
                          <React.Fragment key={`stage-${i}`}>
                            <option disabled className="bg-raised font-bold text-muted">
                              {stageObj.name}
                            </option>
                            {stageObj.substages.map((sub, j) => {
                              const subNum = String(j + 1).padStart(2, '0');
                              const prefix = `${stageNum};${subNum}>${cleanStageName}>`;
                              const val = sub.startsWith(prefix) ? sub : `${prefix}${sub.includes('>') ? sub.split('>').pop() : sub}`;
                              return <option key={val} value={val}>&nbsp;&nbsp;{sub.includes('>') ? sub.split('>').pop() : sub}</option>;
                            })}
                          </React.Fragment>
                        );
                      })}
                    </select>
                  </div>

                  <div className="min-w-0">
                    <label className={labelClass}>Lead Priority Type</label>
                    <select name="priority" value={formData.priority} onChange={handleChange} className={inputClass}>
                      <option value="">Select Priority</option>
                      {priorities.map(p => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Section 3: Contact Person Details */}
              <div>
                <div className={sectionHeadingClass}>
                  👤 <span>Contact Person Information</span>
                </div>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-3.5">
                  <div className="min-w-0">
                    <label className={labelClass}>
                      Contact Person Name <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      name="name"
                      value={formData.name}
                      onChange={handleChange}
                      placeholder="Full name of contact person"
                      required
                      className={inputClass}
                    />
                  </div>

                  <div className="min-w-0">
                    <label className={labelClass}>
                      <span>Contact Mobile Number</span>
                      {duplicateInfo && (
                        <span className="ml-auto text-[0.72rem] font-semibold text-rose-600 dark:text-rose-400">
                          ⚠️ Duplicate Found
                        </span>
                      )}
                    </label>
                    <input
                      type="tel"
                      name="phone"
                      value={formData.phone}
                      onChange={handleChange}
                      placeholder="10-digit mobile number"
                      className={`${inputClass} tabular-nums ${duplicateInfo ? 'border-rose-500 bg-rose-500/10' : ''}`}
                    />
                  </div>

                  <div className="col-span-full min-w-0">
                    <label className={labelClass}>Contact Email Address</label>
                    <input
                      type="email"
                      name="email"
                      value={formData.email}
                      onChange={handleChange}
                      placeholder="contact@company.com"
                      className={inputClass}
                    />
                  </div>
                </div>
              </div>

              {/* Section 4: Business / Client Organization */}
              <div>
                <div className={sectionHeadingClass}>
                  💼 <span>Business / Organization Details</span>
                </div>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-3.5">
                  <div className="min-w-0">
                    <label className={labelClass}>Business Name</label>
                    <input
                      type="text"
                      name="company"
                      value={formData.company}
                      onChange={handleChange}
                      placeholder="Company / Firm / Trading name"
                      className={inputClass}
                    />
                  </div>

                  <div className="min-w-0">
                    <label className={labelClass}>Business Type</label>
                    <select name="business_type" value={formData.business_type} onChange={handleChange} className={inputClass}>
                      <option value="">Select Business Type</option>
                      {fieldForceTenantId ? fieldBusinessTypes?.map(type => (
                        <option key={type} value={type}>{type}</option>
                      )) : <>
                      <option value="Dealer">Dealer</option>
                      <option value="Distributor">Distributor</option>
                      <option value="Retailer">Retailer</option>
                      <option value="Farmer">Farmer</option>
                      <option value="Trader">Trader</option>
                      <option value="Manufacturer">Manufacturer</option>
                      <option value="Service Provider">Service Provider</option>
                      <option value="Other">Other</option>
                      </>}
                    </select>
                  </div>

                  <div className="min-w-0">
                    <label className={labelClass}>
                      <span>Business Contact Number</span>
                      {duplicateInfo && (
                        <span className="ml-auto text-[0.72rem] font-semibold text-rose-600 dark:text-rose-400">
                          ⚠️ Duplicate Found
                        </span>
                      )}
                    </label>
                    <input
                      type="tel"
                      name="business_contact_1"
                      value={formData.business_contact_1}
                      onChange={handleChange}
                      placeholder="Office / landline / business phone"
                      className={`${inputClass} tabular-nums ${duplicateInfo ? 'border-rose-500 bg-rose-500/10' : ''}`}
                    />
                  </div>

                  <div className="min-w-0">
                    <label className={labelClass}>Business Email ID</label>
                    <input
                      type="email"
                      name="business_email_1"
                      value={formData.business_email_1}
                      onChange={handleChange}
                      placeholder="business@domain.com"
                      className={inputClass}
                    />
                  </div>
                </div>
              </div>

              {/* Section 5: Location Details */}
              <div>
                <div className={sectionHeadingClass}>
                  📍 <span>Location Details</span>
                </div>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-3.5">
                  <div className="min-w-0">
                    <label className={labelClass}>State / UT</label>
                    <select
                      name="state_name"
                      value={formData.state_name || ''}
                      onChange={(e) => {
                        const newSt = e.target.value;
                        setFormData(prev => ({ ...prev, state_name: newSt, district_name: '',
                          ...(fieldForceTenantId ? { city_name: '', sales_target_location_id: '' } : {}) }));
                      }}
                      className={inputClass}
                    >
                      <option value="">Select State / UT ({stateOptions.length})</option>
                      {stateOptions.map(st => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </div>

                  <div className="min-w-0">
                    <label className={labelClass}>District Name</label>
                    <select
                      name="district_name"
                      value={formData.district_name || ''}
                      onChange={fieldForceTenantId ? e => {
                        const district = e.target.value;
                        setFormData(prev => ({ ...prev, district_name: district, city_name: '', sales_target_location_id: '' }));
                      } : handleChange}
                      disabled={!formData.state_name}
                      className={`${inputClass} ${!formData.state_name ? 'cursor-not-allowed bg-raised opacity-75' : 'bg-surface'}`}
                    >
                      <option value="">
                        {formData.state_name
                          ? (districtsList.length > 0 ? `Select District (${districtsList.length})` : 'Select District...')
                          : 'Select State First'}
                      </option>
                      {districtsList.map(dt => (
                        <option key={dt} value={dt}>{dt}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="mt-3.5 flex flex-wrap gap-3.5">
                  <div className="min-w-0 flex-[1_1_220px]">
                    <label className={labelClass}>Location Name</label>
                    <LocationNameSelect
                      {...(fieldForceTenantId ? { tenantId: fieldForceTenantId } : {})}
                      value={formData.city_name || ''}
                      locationId={formData.sales_target_location_id || ''}
                      stateName={formData.state_name || ''}
                      districtName={formData.district_name || ''}
                      branchCode={formData.our_company || activeCompany || 'All'}
                      onChange={(sel) => {
                        setFormData(prev => ({
                          ...prev,
                          city_name: sel.location_name,
                          sales_target_location_id: sel.sales_target_location_id || '',
                          ...(sel.state_name && !prev.state_name ? { state_name: sel.state_name } : {}),
                          ...(sel.district_name && !prev.district_name ? { district_name: sel.district_name } : {})
                        }));
                      }}
                      placeholder="Select or type Location Name..."
                      style={inputStyle}
                    />
                  </div>

                  <div className="min-w-0 flex-[1_1_160px]">
                    <label className={labelClass}>PIN Code</label>
                    <input
                      type="text"
                      name="pin_code"
                      inputMode="numeric"
                      maxLength={6}
                      value={formData.pin_code || ''}
                      onChange={(e) => {
                        const cleaned = e.target.value.replace(/\D/g, '').slice(0, 6);
                        setFormData(prev => ({ ...prev, pin_code: cleaned }));
                      }}
                      placeholder="e.g. 141001"
                      className={`${inputClass} tabular-nums`}
                    />
                  </div>

                  <div className="min-w-0 flex-[2_1_320px]">
                    <label className={labelClass}>Full Address</label>
                    <input
                      type="text"
                      name="address"
                      value={formData.address || ''}
                      onChange={handleChange}
                      placeholder="House / Shop No., Street, Village / City, Landmark..."
                      className={inputClass}
                    />
                  </div>
                </div>
              </div>

              {/* Footer inside form */}
              <div className="mt-3 flex items-center justify-end gap-3.5 border-0 border-t border-solid border-line pt-4">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className={`crm-saas-btn-secondary rounded-lg px-5 py-2.5 text-[0.85rem] font-semibold text-muted ${
                    isSubmitting ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                  }`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`btn-primary crm-saas-btn-primary flex items-center gap-2 rounded-lg px-6 py-2.5 text-[0.85rem] font-semibold ${
                    isSubmitting ? 'cursor-not-allowed opacity-80' : 'cursor-pointer'
                  }`}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <>
                      <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-solid border-white border-t-transparent"></span>
                      Registering Lead...
                    </>
                  ) : (
                    'Register Lead'
                  )}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

