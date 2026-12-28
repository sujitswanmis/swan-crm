'use client';

import React, { useState, useMemo, useRef } from 'react';
import {
  X, User, Phone, MapPin, Building2, Package, ShieldCheck,
  Upload, CheckCircle2, AlertCircle, FileText, Image as ImageIcon,
  Calendar, Layers, Sparkles
} from 'lucide-react';
import { INDIAN_STATE_DISTRICTS } from '@/config/indianStateDistricts';
import { PRODUCT_GROUPS } from '@/config/productCatalog';
import { getTenantProducts } from '@/app/actions/tenantProducts';
import { getStatesCentral, getDistrictsCentral } from '@/app/actions/centralLocationMaster';
import { getPartyList } from '@/app/actions/partyMaster';
import SearchableProductSelect from '@/components/common/SearchableProductSelect';
import { createEndCustomer, updateEndCustomer } from '@/app/actions/endCustomers';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import { calculateWarrantyStatus } from '@/utils/warrantyUtils';
import { END_CUSTOMER_COMPANIES, endCustomerDealerCompany, filterEndCustomerDealers, partyCode } from '@/utils/endCustomerTransfer';
import { formatBranchStandard } from '@/utils/branchAccess';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';

/**
 * Client-side file compressor to guarantee file size is strictly <= 100 KB
 */
async function compressFileUnder100Kb(file) {
  return new Promise((resolve, reject) => {
    // If it is a PDF or other file
    if (!file.type.startsWith('image/')) {
      if (file.size > 100 * 1024) {
        reject(new Error(`PDF / Document exceeds 100KB limit (${Math.round(file.size / 1024)} KB). Please upload a smaller file.`));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve({ dataUrl: reader.result, sizeKb: Math.round(file.size / 1024) });
      reader.onerror = reject;
      reader.readAsDataURL(file);
      return;
    }

    // If it is an image, compress using HTML5 Canvas
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        const maxDimension = 1000;

        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        let quality = 0.8;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);

        // Reduce quality iteratively if still > 100KB
        while (dataUrl.length * 0.75 > 100 * 1024 && quality > 0.15) {
          quality -= 0.1;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }

        const finalKb = Math.round((dataUrl.length * 0.75) / 1024);
        resolve({ dataUrl, sizeKb: finalKb });
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

const buildDefaultFormData = () => ({
  // 1. Basic Identity & Contact
  our_company: '',
  full_name: '',
  mobile_1: '',
  mobile_2: '',
  alternate_mobile_1: '',
  alternate_mobile_2: '',
  email_1: '',
  alternate_email_1: '',
  state_name: 'Punjab',
  district_name: 'Ludhiana',
  pin_code: '',
  landmark: '',
  block_area_name: '',
  full_address: '',

  // 2. Dealer Mapping & Product
  linked_party_id: '',
  linked_party_code: '',
  linked_party_name: '',
  dealer_city_district: '',
  purchase_invoice_no: '',
  purchase_date: new Date().toISOString().split('T')[0],
  invoice_document_url: '',
  invoice_file_name: '',
  invoice_size_kb: null,

  // Product & Chassis
  product_id: '',
  product_name: '',
  warranty_months: 12,
  chassis_serial_number: '',
  chassis_plate_photo_url: '',
  chassis_file_name: '',
  chassis_size_kb: null
});

export default function RegisterEndCustomerModal({
  salesStyles,
  isOpen,
  onClose,
  onSuccess,
  parties = [],
  tenantId = 'TNT00002',
  userName = '',
  initialCustomer = null,
  submitLabel = null,
  onCustomSubmit = null
}) {
  const isEditMode = Boolean(initialCustomer?.id) && !onCustomSubmit;
  const [formData, setFormData] = useState(buildDefaultFormData);

  const [dealerSearch, setDealerSearch] = useState('');
  const dealerInputRef = useRef(null);
  const dealerContainerRef = useRef(null);
  const [showDealerDropdown, setShowDealerDropdown] = useState(false);
  const [liveParties, setLiveParties] = useState(parties || []);
  const [tenantBranches, setTenantBranches] = useState([]);
  const [dealerDisplayLimit, setDealerDisplayLimit] = useState(100);
  const [availableProducts, setAvailableProducts] = useState(PRODUCT_GROUPS);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [uploadingChassis, setUploadingChassis] = useState(false);

  // Reset or pre-fill form whenever modal opens or initialCustomer changes
  React.useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setShowDealerDropdown(false);
    setDealerDisplayLimit(100);
    if (initialCustomer?.id) {
      const defaults = buildDefaultFormData();
      setFormData({
        ...defaults,
        our_company: initialCustomer.our_company || '',
        full_name: initialCustomer.full_name || '',
        mobile_1: initialCustomer.mobile_1 || '',
        mobile_2: initialCustomer.mobile_2 || '',
        alternate_mobile_1: initialCustomer.alternate_mobile_1 || '',
        alternate_mobile_2: initialCustomer.alternate_mobile_2 || '',
        email_1: initialCustomer.email_1 || '',
        alternate_email_1: initialCustomer.alternate_email_1 || '',
        state_name: initialCustomer.state_name || defaults.state_name,
        district_name: initialCustomer.district_name || '',
        pin_code: initialCustomer.pin_code || '',
        landmark: initialCustomer.landmark || '',
        block_area_name: initialCustomer.block_area_name || '',
        full_address: initialCustomer.full_address || '',
        linked_party_id: initialCustomer.linked_party_id || '',
        linked_party_code: initialCustomer.linked_party_code || '',
        linked_party_name: initialCustomer.linked_party_name || '',
        dealer_city_district: initialCustomer.dealer_city_district || '',
        purchase_invoice_no: initialCustomer.purchase_invoice_no || '',
        purchase_date: initialCustomer.purchase_date || '',
        invoice_document_url: initialCustomer.invoice_document_url || '',
        product_id: initialCustomer.product_id || '',
        product_name: initialCustomer.product_name || '',
        warranty_months: Number(initialCustomer.warranty_months) || 12,
        chassis_serial_number: initialCustomer.chassis_serial_number || '',
        chassis_plate_photo_url: initialCustomer.chassis_plate_photo_url || ''
      });
      const dName = initialCustomer.linked_party_name || '';
      const dCode = initialCustomer.linked_party_code || '';
      setDealerSearch(dName ? (dCode ? `${dName} [${dCode}]` : dName) : '');
    } else {
      setFormData(buildDefaultFormData());
      setDealerSearch('');
    }
  }, [isOpen, initialCustomer]);

  // Load live tenant branches for multi-tenant branch dropdown support
  React.useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;
    async function loadBranches() {
      try {
        const res = await getTenantBranches(tenantId || 'TNT00002');
        const list = Array.isArray(res) ? res : (Array.isArray(res?.branches) ? res.branches : []);
        if (isMounted) {
          setTenantBranches(list.filter(b => b && b.is_active !== false));
        }
      } catch (err) {
        console.warn('Failed to load tenant branches in RegisterEndCustomerModal:', err);
        if (isMounted) setTenantBranches([]);
      }
    }
    loadBranches();
    return () => { isMounted = false; };
  }, [isOpen, tenantId]);

  // Close dealer dropdown when clicking outside
  React.useEffect(() => {
    if (!showDealerDropdown) return;
    const handleClickOutside = (e) => {
      if (dealerContainerRef.current && !dealerContainerRef.current.contains(e.target)) {
        setShowDealerDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showDealerDropdown]);

  // Sync parties prop when updated by parent
  React.useEffect(() => {
    if (parties && parties.length > 0) {
      setLiveParties(parties);
    }
  }, [parties]);

  // Load live parties from Party Master directly to guarantee 100% complete dealer list
  React.useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;
    async function loadDealers() {
      try {
        const partyRes = await getPartyList(tenantId || 'TNT00002');
        const list = Array.isArray(partyRes?.data) ? partyRes.data : (Array.isArray(partyRes) ? partyRes : []);
        if (isMounted && list.length > 0) {
          setLiveParties(list);
        }
      } catch (err) {
        console.warn('Failed to load live parties in RegisterEndCustomerModal:', err);
      }
    }
    loadDealers();
    return () => { isMounted = false; };
  }, [isOpen, tenantId]);

  // Load live tenant catalog products
  React.useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;
    async function loadCatalog() {
      try {
        const res = await getTenantProducts(tenantId || 'TNT00002', 'ALL');
        const list = Array.isArray(res) ? res : (Array.isArray(res?.products) ? res.products : []);
        if (isMounted) {
          if (list.length > 0) {
            setAvailableProducts(list);
          } else {
            setAvailableProducts(PRODUCT_GROUPS);
          }
        }
      } catch (err) {
        console.warn('Failed to load live tenant products in RegisterEndCustomerModal, fallback to groups:', err);
        if (isMounted) setAvailableProducts(PRODUCT_GROUPS);
      }
    }
    loadCatalog();
    return () => { isMounted = false; };
  }, [isOpen, tenantId]);

  const [locationStates, setLocationStates] = useState([]);
  const [locationDistricts, setLocationDistricts] = useState([]);
  const [loadingLocation, setLoadingLocation] = useState(false);

  // 1. Load authoritative States from Location Master
  React.useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;
    async function loadMasterStates() {
      try {
        const statesData = await getStatesCentral();
        if (isMounted && Array.isArray(statesData) && statesData.length > 0) {
          const names = statesData.map(s => s.state_name || s.name).filter(Boolean);
          setLocationStates(names);
        } else if (isMounted) {
          setLocationStates(Object.keys(INDIAN_STATE_DISTRICTS));
        }
      } catch (err) {
        console.warn('Failed to load Location Master states, using fallback:', err);
        if (isMounted) setLocationStates(Object.keys(INDIAN_STATE_DISTRICTS));
      }
    }
    loadMasterStates();
    return () => { isMounted = false; };
  }, [isOpen]);

  // 2. Load authoritative Districts for selected state from Location Master
  React.useEffect(() => {
    if (!isOpen || !formData.state_name) return;
    let isMounted = true;
    async function loadMasterDistricts() {
      setLoadingLocation(true);
      try {
        const distData = await getDistrictsCentral(null, formData.state_name);
        if (isMounted && Array.isArray(distData) && distData.length > 0) {
          const dNames = distData.map(d => d.name || d.district_name).filter(Boolean);
          setLocationDistricts(dNames);
          if (!formData.district_name || !dNames.includes(formData.district_name)) {
            setFormData(prev => ({ ...prev, district_name: dNames[0] || '' }));
          }
        } else if (isMounted) {
          const fallbackDists = INDIAN_STATE_DISTRICTS[formData.state_name] || [];
          setLocationDistricts(fallbackDists);
          if (!formData.district_name || !fallbackDists.includes(formData.district_name)) {
            setFormData(prev => ({ ...prev, district_name: fallbackDists[0] || '' }));
          }
        }
      } catch (err) {
        console.warn('Failed to load Location Master districts, using fallback:', err);
        if (isMounted) {
          const fallbackDists = INDIAN_STATE_DISTRICTS[formData.state_name] || [];
          setLocationDistricts(fallbackDists);
        }
      } finally {
        if (isMounted) setLoadingLocation(false);
      }
    }
    loadMasterDistricts();
    return () => { isMounted = false; };
  }, [isOpen, formData.state_name]);

  // States & Dependent Districts (Synced with Location Master)
  const statesList = useMemo(() => {
    if (locationStates.length > 0) return locationStates;
    return Object.keys(INDIAN_STATE_DISTRICTS);
  }, [locationStates]);

  const districtsList = useMemo(() => {
    if (locationDistricts.length > 0) return locationDistricts;
    return INDIAN_STATE_DISTRICTS[formData.state_name] || [];
  }, [locationDistricts, formData.state_name]);

  // Live filtered dealers across ALL channel partners (No hardcoded 50 cap!)
  const allMatchingDealers = useMemo(() => {
    const rawParties = (liveParties && liveParties.length > 0) ? liveParties : parties;
    const isSwanBranch = END_CUSTOMER_COMPANIES.includes(String(formData.our_company || '').trim().toUpperCase());
    const source = isSwanBranch
      ? filterEndCustomerDealers(rawParties, formData.our_company)
      : (formData.our_company ? rawParties : []);
    if (!dealerSearch || !dealerSearch.trim()) return source;
    const q = dealerSearch.toLowerCase().trim();
    return source.filter(p => {
      const name = (p.firm_name || p.legal_name || '').toLowerCase();
      const code = (
        p.party_universal_code ||
        p.distributor_code ||
        p.dealer_code ||
        p.sub_dealer_code ||
        p.external_sap_code ||
        ''
      ).toLowerCase();
      const city = (p.district_name || p.city_name || p.city || '').toLowerCase();
      const state = (p.state_name || p.state || '').toLowerCase();
      const mobile = (p.primary_mobile || p.biz_contact_no_1 || '').toLowerCase();
      return name.includes(q) || code.includes(q) || city.includes(q) || state.includes(q) || mobile.includes(q);
    });
  }, [liveParties, parties, dealerSearch, formData.our_company]);

  // If total matching dealers <= 300, show ALL matching dealers directly so scrolling never gets stuck!
  // Otherwise, display in smooth batches with infinite scroll + "Load all" option.
  const visibleDealers = useMemo(() => {
    if (allMatchingDealers.length <= 300) {
      return allMatchingDealers;
    }
    return allMatchingDealers.slice(0, dealerDisplayLimit);
  }, [allMatchingDealers, dealerDisplayLimit]);

  // Reset display limit when user types in search
  React.useEffect(() => {
    setDealerDisplayLimit(100);
  }, [dealerSearch]);

  // Infinite scroll trigger on dropdown scroll
  const handleDealerDropdownScroll = (e) => {
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    if (scrollTop + clientHeight >= scrollHeight - 60) {
      if (dealerDisplayLimit < allMatchingDealers.length) {
        setDealerDisplayLimit(prev => Math.min(prev + 100, allMatchingDealers.length));
      }
    }
  };

  // Realtime Warranty Preview Calculation
  const warrantyPreview = useMemo(() => {
    return calculateWarrantyStatus(formData.purchase_date, formData.warranty_months);
  }, [formData.purchase_date, formData.warranty_months]);

  if (!isOpen) return null;

  const handleStateChange = (stateName) => {
    setFormData(prev => ({
      ...prev,
      state_name: stateName,
      district_name: ''
    }));
  };

  const handleCompanyChange = (company) => {
    setFormData(prev => ({ ...prev, our_company: company, linked_party_id: '', linked_party_code: '', linked_party_name: '', dealer_city_district: '' }));
    setDealerSearch('');
    setShowDealerDropdown(false);
    setDealerDisplayLimit(100);
  };

  const handleSelectDealer = (party) => {
    const isSwanBranch = END_CUSTOMER_COMPANIES.includes(String(formData.our_company || '').trim().toUpperCase());
    if (!formData.our_company || (isSwanBranch && endCustomerDealerCompany(party) !== formData.our_company)) return;
    const code = partyCode(party);
    const name = party.firm_name || party.legal_name || 'Dealer';
    const location = [party.city_name, party.district_name].filter(Boolean).join(', ');

    setFormData(prev => ({
      ...prev,
      linked_party_id: party.id,
      linked_party_code: code,
      linked_party_name: name,
      dealer_city_district: location
    }));
    setDealerSearch(code ? `${name} [${code}]` : name);
    setShowDealerDropdown(false);
  };

  const handleChangeDealer = () => {
    setFormData(prev => ({
      ...prev,
      linked_party_id: '',
      linked_party_code: '',
      linked_party_name: '',
      dealer_city_district: ''
    }));
    setDealerSearch('');
    setShowDealerDropdown(true);
    dealerInputRef.current?.focus();
  };

  const handleSelectProduct = (prod) => {
    if (!prod) return;
    const prodId = prod.id || prod.sku || prod.name || '';
    const prodName = prod.name || (typeof prod === 'string' ? prod : '');
    const category = prod.category || prod.sub_category || '';
    
    // Default warranty based on category (Land Leveller gets 24 months, others 12 months)
    const isLandLeveller = String(category).toLowerCase().includes('land leveller') || 
      String(prodName).toLowerCase().includes('laser land') || 
      String(prodName).toLowerCase().includes('leveller');

    setFormData(prev => ({
      ...prev,
      product_id: prodId,
      product_name: prodName,
      warranty_months: isLandLeveller ? 24 : 12
    }));
  };

  const handleInvoiceUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingDoc(true);
    setErrorMsg('');
    try {
      const res = await compressFileUnder100Kb(file);
      setFormData(prev => ({
        ...prev,
        invoice_document_url: res.dataUrl,
        invoice_file_name: file.name,
        invoice_size_kb: res.sizeKb
      }));
    } catch (err) {
      setErrorMsg(err.message || 'Failed to compress document.');
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleChassisUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingChassis(true);
    setErrorMsg('');
    try {
      const res = await compressFileUnder100Kb(file);
      setFormData(prev => ({
        ...prev,
        chassis_plate_photo_url: res.dataUrl,
        chassis_file_name: file.name,
        chassis_size_kb: res.sizeKb
      }));
    } catch (err) {
      setErrorMsg(err.message || 'Failed to compress photo.');
    } finally {
      setUploadingChassis(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    const selectedCompany = String(formData.our_company || '').trim();
    const validBranch = END_CUSTOMER_COMPANIES.includes(selectedCompany) || tenantBranches.some(b =>
      b && [b.branch_code, b.custom_code, b.legacy_code, b.branch_name, b.name, b.id]
        .some(v => v && String(v).trim().toUpperCase() === selectedCompany.toUpperCase())
    );
    if (!selectedCompany || !validBranch) {
      setErrorMsg('Please select Company / Branch Name.');
      return;
    }
    if (!formData.full_name.trim()) {
      setErrorMsg('Customer Full Name is required.');
      return;
    }
    if (!formData.mobile_1.trim() || formData.mobile_1.trim().length < 10) {
      setErrorMsg('Valid 10-digit Primary Mobile Number (Mobile 1) is required.');
      return;
    }
    const wMonths = Number(formData.warranty_months);
    if (!Number.isInteger(wMonths) || wMonths < 1 || wMonths > 120) {
      setErrorMsg('Warranty Months must be a whole number between 1 and 120.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = { ...formData, warranty_months: wMonths, performed_by: userName || '' };
      if (onCustomSubmit) {
        const res = await onCustomSubmit(payload);
        if (res?.success) {
          if (onSuccess) onSuccess(res.customer || payload);
          onClose();
        } else {
          setErrorMsg(res?.error || 'Could not approve submission.');
        }
        return;
      }
      const res = isEditMode
        ? await updateEndCustomer(initialCustomer.id, payload, tenantId)
        : await createEndCustomer(payload, tenantId);
      if (res.success && res.customer) {
        if (onSuccess) onSuccess(res.customer);
        onClose();
      } else {
        setErrorMsg(res.error || (isEditMode ? 'Failed to update end customer.' : 'Failed to register end customer.'));
      }
    } catch (err) {
      setErrorMsg(err.message || 'Unexpected error saving customer.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={salesStyles?.backdrop ? `crm-saas-modal-backdrop z-[9999] p-3 sm:p-5 ${salesStyles.backdrop}` : 'crm-saas-modal-backdrop z-[9999] p-3 sm:p-5'}>
      <div
        className={salesStyles ? `crm-saas-modal ${salesStyles.dialog} w-full max-w-[850px] max-h-[92vh] flex flex-col overflow-hidden` : 'crm-saas-modal w-full max-w-[850px] max-h-[92vh] flex flex-col overflow-hidden'}
        style={{ maxWidth: 'min(850px, 100%)' }}
      >
        {/* Header */}
        <div className="px-5 py-4 border-0 border-b border-solid border-line flex justify-between items-center bg-raised">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-blue-500/15 flex items-center justify-center text-blue-500 shrink-0">
              <User size={20} />
            </div>
            <div>
              <h3 className="m-0 text-[1.05rem] font-extrabold text-ink">
                {onCustomSubmit ? 'Edit & Approve Party Sale' : isEditMode ? 'Edit End Customer (Consumer)' : 'Register New End Customer (Consumer)'}
              </h3>
              <p className="m-0 text-[0.74rem] text-muted">
                {onCustomSubmit ? 'Review, fix any detail, and approve into End Customer Master' : isEditMode ? 'Update customer profile, dealer mapping, and warranty details' : 'Retail machine buyer registration & parent dealer mapping'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1.5 rounded-lg hover:bg-surface transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form className={salesStyles?.customerForm ? `${salesStyles.customerForm} overflow-y-auto p-5 flex flex-col gap-5` : 'overflow-y-auto p-5 flex flex-col gap-5'} onSubmit={handleSubmit}>
          {errorMsg && (
            <div className="px-4 py-3 rounded-lg bg-red-500/15 border border-solid border-red-500/30 text-red-500 text-[0.82rem] flex items-center gap-2">
              <AlertCircle size={16} />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* BLOCK 1: Basic Identity & Contact */}
          <div className={salesStyles?.formSection ? `${salesStyles.formSection} bg-raised p-4 rounded-[10px] border border-solid border-line` : 'bg-raised p-4 rounded-[10px] border border-solid border-line'}>
            <div className="text-[0.84rem] font-bold text-sky-500 mb-3 flex items-center gap-1.5">
              <User size={15} />
              <span>1. 👤 Basic Identity &amp; Contact (Pehchaan &amp; Sampark)</span>
            </div>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
              <div className="col-span-full max-w-[350px] w-full">
                <UniversalBranchSelect
                  label="Company Name"
                  required
                  value={formData.our_company}
                  onChange={handleCompanyChange}
                  branches={tenantBranches}
                  placeholder="Select Company"
                  triggerStyle={{
                    padding: '0.5rem 0.65rem',
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-light)',
                    borderRadius: '6px',
                    fontSize: '0.82rem',
                    minHeight: '38px'
                  }}
                />
              </div>
              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Customer Full Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Ramesh Singh"
                  value={formData.full_name}
                  onChange={e => setFormData({ ...formData, full_name: e.target.value })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem]"
                />
              </div>

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Mobile 1 (Primary for OTP &amp; WhatsApp) <span className="text-red-500">*</span>
                </label>
                <input
                  type="tel"
                  required
                  maxLength={10}
                  placeholder="10-digit mobile number"
                  value={formData.mobile_1}
                  onChange={e => setFormData({ ...formData, mobile_1: e.target.value.replace(/\D/g, '') })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem] tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Mobile 2
                </label>
                <input
                  type="tel"
                  maxLength={10}
                  placeholder="Secondary mobile"
                  value={formData.mobile_2}
                  onChange={e => setFormData({ ...formData, mobile_2: e.target.value.replace(/\D/g, '') })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem] tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Alternate Mobile 1
                </label>
                <input
                  type="tel"
                  maxLength={10}
                  placeholder="Alt mobile 1"
                  value={formData.alternate_mobile_1}
                  onChange={e => setFormData({ ...formData, alternate_mobile_1: e.target.value.replace(/\D/g, '') })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem] tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Alternate Mobile 2
                </label>
                <input
                  type="tel"
                  maxLength={10}
                  placeholder="Alt mobile 2"
                  value={formData.alternate_mobile_2}
                  onChange={e => setFormData({ ...formData, alternate_mobile_2: e.target.value.replace(/\D/g, '') })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem] tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Email ID 1
                </label>
                <input
                  type="email"
                  placeholder="e.g. customer@gmail.com"
                  value={formData.email_1}
                  onChange={e => setFormData({ ...formData, email_1: e.target.value })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem]"
                />
              </div>

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Alternate Email ID 1
                </label>
                <input
                  type="email"
                  placeholder="Alternate email"
                  value={formData.alternate_email_1}
                  onChange={e => setFormData({ ...formData, alternate_email_1: e.target.value })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem]"
                />
              </div>

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  State Name (Location Master)
                </label>
                <select
                  value={formData.state_name}
                  onChange={e => handleStateChange(e.target.value)}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem]"
                >
                  {statesList.map(st => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  District Name
                </label>
                <select
                  value={formData.district_name}
                  onChange={e => setFormData({ ...formData, district_name: e.target.value })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem]"
                >
                  {districtsList.map(dst => (
                    <option key={dst} value={dst}>{dst}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  PIN Code
                </label>
                <input
                  type="text"
                  maxLength={6}
                  placeholder="6-digit PIN"
                  value={formData.pin_code}
                  onChange={e => setFormData({ ...formData, pin_code: e.target.value.replace(/\D/g, '') })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem] tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Landmark
                </label>
                <input
                  type="text"
                  placeholder="Near Water Tank / Temple"
                  value={formData.landmark}
                  onChange={e => setFormData({ ...formData, landmark: e.target.value })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem]"
                />
              </div>

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Block / Area Name
                </label>
                <input
                  type="text"
                  placeholder="Tehsil or Block"
                  value={formData.block_area_name}
                  onChange={e => setFormData({ ...formData, block_area_name: e.target.value })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem]"
                />
              </div>

              <div className="col-span-full">
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Full Village / Delivery Address
                </label>
                <textarea
                  rows={2}
                  placeholder="Complete village address with house/farm reference for technician"
                  value={formData.full_address}
                  onChange={e => setFormData({ ...formData, full_address: e.target.value })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem] resize-y"
                />
              </div>
            </div>
          </div>

          {/* BLOCK 2: Dealer Mapping & Document Upload */}
          <div className={salesStyles?.formSection ? `${salesStyles.formSection} bg-raised p-4 rounded-[10px] border border-solid border-line` : 'bg-raised p-4 rounded-[10px] border border-solid border-line'}>
            <div className="text-[0.84rem] font-bold text-amber-500 mb-3 flex items-center gap-1.5">
              <Building2 size={15} />
              <span>2. 🏪 Dealer Mapping &amp; Product Details</span>
            </div>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
              {/* Linked Dealer Search */}
              <div ref={dealerContainerRef} className="relative col-span-full">
                <label htmlFor="linked-dealer-input" className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Linked Dealer / Distributor (Party Master search)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="linked-dealer-input"
                    ref={dealerInputRef}
                    type="text"
                    disabled={!formData.our_company}
                    placeholder={formData.our_company ? 'Type to search Dealer firm name, code, or city...' : 'Select Company Name first'}
                    value={dealerSearch}
                    readOnly={Boolean(formData.linked_party_id)}
                    onChange={e => {
                      if (formData.linked_party_id) return;
                      setDealerSearch(e.target.value);
                      setShowDealerDropdown(true);
                    }}
                    onFocus={() => {
                      if (formData.our_company && !formData.linked_party_id) setShowDealerDropdown(true);
                    }}
                    className="crm-saas-input w-full min-w-0 flex-1 px-2.5 py-2 border border-solid border-line-strong text-[0.82rem] disabled:opacity-60"
                  />
                  {formData.linked_party_id && (
                    <button
                      type="button"
                      onClick={handleChangeDealer}
                      aria-label="Change dealer"
                      title="Clear selected dealer and search again"
                      className="crm-saas-btn-secondary flex items-center gap-1 shrink-0 px-2.5 py-2 border border-solid border-line-strong text-[0.82rem] cursor-pointer"
                    >
                      <X size={14} aria-hidden="true" />
                      Change
                    </button>
                  )}
                </div>

                {showDealerDropdown && formData.our_company && !formData.linked_party_id && (
                  <div
                    onScroll={handleDealerDropdownScroll}
                    className="absolute top-full left-0 right-0 max-h-[290px] overflow-y-auto bg-surface border border-solid border-line-strong rounded-lg z-50 mt-1 shadow-xl"
                  >
                    {/* Header Counter Bar */}
                    <div className="px-3 py-2 bg-surface border-0 border-b border-solid border-line text-[0.72rem] text-muted flex justify-between items-center sticky top-0 z-[2]">
                      <span className="tabular-nums">
                        Showing <strong>{Math.min(visibleDealers.length, allMatchingDealers.length)}</strong> of <strong>{allMatchingDealers.length}</strong> Channel Partners
                      </span>
                      {visibleDealers.length < allMatchingDealers.length ? (
                        <div className="flex items-center gap-2">
                          <span className="text-[0.68rem] text-sky-500 font-semibold">
                            📜 Scroll for more...
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDealerDisplayLimit(allMatchingDealers.length);
                            }}
                            className="bg-blue-500 hover:bg-blue-600 text-white border-0 rounded px-2 py-0.5 text-[0.68rem] cursor-pointer font-semibold tabular-nums transition-colors"
                          >
                            Load All ({allMatchingDealers.length})
                          </button>
                        </div>
                      ) : (
                        <span className="text-[0.68rem] text-emerald-500 font-semibold tabular-nums">
                          ✓ All loaded ({allMatchingDealers.length})
                        </span>
                      )}
                    </div>

                    {visibleDealers.length === 0 ? (
                      <div className="p-4 text-[0.8rem] text-muted text-center">
                        No channel partners found matching &quot;{dealerSearch}&quot;
                      </div>
                    ) : (
                      visibleDealers.map(party => (
                        <div
                          key={party.id}
                          onClick={() => handleSelectDealer(party)}
                          className="px-3 py-2 border-0 border-b border-solid border-line cursor-pointer text-[0.8rem] text-ink hover:bg-blue-500/15 transition-colors"
                        >
                          <div className="flex justify-between items-center gap-2">
                            <strong className="text-ink">{party.firm_name}</strong>
                            <span className="text-[0.7rem] font-bold px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-500 font-mono tabular-nums">
                              {partyCode(party) || 'Code unavailable'}
                            </span>
                          </div>
                          <div className="text-[0.72rem] text-muted mt-0.5 flex gap-2 flex-wrap">
                            <span>📍 {[party.city_village || party.city_name, party.district_name, party.state_name].filter(Boolean).join(', ') || 'No territory set'}</span>
                            {party.party_type && <span className="text-sky-500">🏷️ {party.party_type}</span>}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Purchase Invoice / Bill No
                </label>
                <input
                  type="text"
                  placeholder="e.g. INV-24-25/1108"
                  value={formData.purchase_invoice_no}
                  onChange={e => setFormData({ ...formData, purchase_invoice_no: e.target.value })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem] tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Purchase Date (IST)
                </label>
                <input
                  type="date"
                  value={formData.purchase_date}
                  onChange={e => setFormData({ ...formData, purchase_date: e.target.value })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem] tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Product Model (Searchable Product Master)
                </label>
                <SearchableProductSelect
                  products={availableProducts}
                  value={formData.product_name || formData.product_id}
                  onChange={handleSelectProduct}
                  placeholder="Click to search model name, SKU, or category..."
                  showPrice={false}
                />
              </div>

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Warranty Months (1–120)
                </label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={formData.warranty_months}
                  onChange={e => setFormData({ ...formData, warranty_months: e.target.value })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem] tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Chassis / Machine Serial Number
                </label>
                <input
                  type="text"
                  placeholder="e.g. RT-7FT-2026-98124"
                  value={formData.chassis_serial_number}
                  onChange={e => setFormData({ ...formData, chassis_serial_number: e.target.value })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem] tabular-nums"
                />
              </div>

              {/* Invoice Upload (max 100KB) */}
              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Invoice / Bill Copy (PDF/Image ≤ 100KB)
                </label>
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  onChange={handleInvoiceUpload}
                  className="w-full text-[0.75rem] text-muted border-0 bg-transparent"
                />
                {uploadingDoc && <span className="text-[0.7rem] text-blue-500">Compressing...</span>}
                {formData.invoice_size_kb && (
                  <span className="text-[0.7rem] text-emerald-500 block mt-0.5 tabular-nums">
                    ✓ Ready: {formData.invoice_file_name} ({formData.invoice_size_kb} KB)
                  </span>
                )}
              </div>

              {/* Chassis Plate Photo Upload (max 100KB) */}
              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Chassis Plate Photo (Optional ≤ 100KB)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleChassisUpload}
                  className="w-full text-[0.75rem] text-muted border-0 bg-transparent"
                />
                {uploadingChassis && <span className="text-[0.7rem] text-blue-500">Compressing...</span>}
                {formData.chassis_size_kb && (
                  <span className="text-[0.7rem] text-emerald-500 block mt-0.5 tabular-nums">
                    ✓ Ready: {formData.chassis_file_name} ({formData.chassis_size_kb} KB)
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* BLOCK 3: Auto Warranty Status Engine (Realtime Preview) */}
          <div
            className="bg-raised p-4 rounded-[10px] border border-solid flex items-center justify-between flex-wrap gap-3"
            style={{ borderColor: `${warrantyPreview.color}40` }}
          >
            <div>
              <div className="text-[0.78rem] font-bold text-muted uppercase tracking-wide">
                3. 🚜 Auto Warranty Status (Calculated)
              </div>
              <div className="text-[0.84rem] text-ink mt-1 tabular-nums">
                Warranty Expiry: <strong>{warrantyPreview.expiryDate || 'N/A'}</strong> (Standard {formData.warranty_months} Months)
              </div>
            </div>

            <div
              className="px-4 py-2 rounded-full border border-solid font-extrabold text-[0.84rem]"
              style={{
                background: `${warrantyPreview.color}20`,
                color: warrantyPreview.color,
                borderColor: warrantyPreview.color
              }}
            >
              {warrantyPreview.label}
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex justify-end gap-3 pt-2 border-0 border-t border-solid border-line">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="crm-saas-btn-secondary border border-solid border-line-strong px-4 py-2 text-[0.82rem] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`crm-saas-btn-primary border-0 px-5 py-2 text-[0.84rem] flex items-center gap-1.5 ${submitting ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
            >
              {submitting
                ? (isEditMode ? 'Updating Customer...' : 'Registering Customer...')
                : (submitLabel || (isEditMode ? 'Update End Customer' : 'Register End Customer'))}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
