'use client';
import SubscriptionEntry from '@/components/SaaS/SubscriptionEntry';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Upload, Building2, MapPin, FileText, Save, Plus, Search,
  Edit3, Trash2, Phone, Mail, User, ShieldCheck, CheckCircle2,
  AlertCircle, X, Compass, Globe, Briefcase, Factory, Warehouse, Building, Lock
} from 'lucide-react';
import { logAuditAction } from '@/app/actions/audit';
import { getTenantBranches, saveTenantBranch, deleteTenantBranch } from '@/app/actions/tenantBranches';
import ProfilePhotoPolicy from './ProfilePhotoPolicy';
import ErrorBoundary from '@/components/ErrorBoundary';
import { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import tileStyles from '@/components/common/MobileTableView.module.css';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { useTableColumnResize, ColumnResizer } from '@/utils/tableColumnResize';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

const LOCATION_TYPES = [
  { id: 'Headquarters', label: 'Headquarters / Main Office', icon: Building },
  { id: 'Branch Office', label: 'Branch Office / Regional Hub', icon: Briefcase },
  { id: 'Factory / Plant', label: 'Factory / Manufacturing Plant', icon: Factory },
  { id: 'Warehouse / Godown', label: 'Warehouse / Distribution Center', icon: Warehouse },
  { id: 'Sales Territory', label: 'Sales Office / Territory Hub', icon: Compass }
];

export default function BusinessProfile({ userCompany = '', billingRole, billingAccess }) {
  const effectiveCompany = userCompany || 'Swan Hosting';

  const resolveInitialSubTab = () => {
    if (typeof window !== 'undefined') {
      const path = (window.location.pathname || '').toLowerCase();
      const params = new URLSearchParams(window.location.search);
      const tabParam = (params.get('tab') || params.get('subtab') || '').toLowerCase();

      if (path.includes('/branch') || path.includes('/branches') || tabParam === 'branch' || tabParam === 'branches') {
        return 'branches';
      }
      if (path.includes('/headoffice') || path.includes('/head-office') || tabParam === 'headoffice' || tabParam === 'head-office' || tabParam === 'profile') {
        return 'profile';
      }
    }
    return 'profile';
  };

  const [subTab, setSubTab] = useState(resolveInitialSubTab);

  const handleSwitchSubTab = (newTab) => {
    setSubTab(newTab);
    if (typeof window !== 'undefined' && window.history && window.history.pushState) {
      const targetRoute = newTab === 'branches' ? '/settings/business/branch' : '/settings/business/headoffice';
      if (window.location.pathname !== targetRoute) {
        window.history.pushState(null, '', targetRoute);
      }
    }
  };

  // Sync with browser back/forward buttons (popstate)
  useEffect(() => {
    const handlePopState = () => {
      const path = (window.location.pathname || '').toLowerCase();
      const params = new URLSearchParams(window.location.search);
      const tabParam = (params.get('tab') || params.get('subtab') || '').toLowerCase();
      if (path.includes('/branch') || path.includes('/branches') || tabParam === 'branch' || tabParam === 'branches') {
        setSubTab('branches');
      } else if (path.includes('/headoffice') || path.includes('/head-office') || tabParam === 'headoffice' || tabParam === 'head-office' || tabParam === 'profile') {
        setSubTab('profile');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const [loading, setLoading] = useState(false);
  const [saveMessage, setSaveMessage] = useState(null);

  // --- TAB 1: Company Profile State ---
  const [formData, setFormData] = useState({
    companyName: effectiveCompany,
    address: '123 Tech Park, Cyber City',
    gstin: '27AADCB2230M1Z2',
    phone: '',
    email: '',
    website: ''
  });

  // Load saved company profile from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem(`crm_business_profile_${effectiveCompany}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        setFormData(prev => ({ ...prev, ...parsed }));
      }
    } catch (_) {}
  }, [effectiveCompany]);

  const handleSaveProfile = () => {
    setLoading(true);
    try {
      localStorage.setItem(`crm_business_profile_${effectiveCompany}`, JSON.stringify(formData));
      logAuditAction('Update Business Profile', `Updated business profile: ${formData.companyName}`);
      setSaveMessage('Business Profile details saved successfully!');
      setTimeout(() => setSaveMessage(null), 3500);
    } catch (e) {
      console.error('Audit Log failed', e);
    } finally {
      setTimeout(() => setLoading(false), 500);
    }
  };

  // --- TAB 2: Multi-Branch Management State ---
  const [branches, setBranches] = useState([]);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [branchSearch, setBranchSearch] = useState('');
  const [branchTypeFilter, setBranchTypeFilter] = useState('ALL');

  // Branch Modal State
  const [showBranchModal, setShowBranchModal] = useState(false);
  const [editingBranch, setEditingBranch] = useState(null);
  const [savingBranch, setSavingBranch] = useState(false);
  const [branchModalError, setBranchModalError] = useState(null);

  const [branchFormData, setBranchFormData] = useState({
    branchName: '',
    branchCode: '',
    customCode: '',
    locationType: 'Branch Office',
    address: '',
    city: '',
    state: '',
    pincode: '',
    gstin: '',
    phone: '',
    email: '',
    inchargeName: '',
    radiusMeters: 200,
    isActive: true
  });

  // Load branches
  const loadBranches = async () => {
    setLoadingBranches(true);
    try {
      const res = await getTenantBranches(effectiveCompany);
      if (res.success) {
        setBranches(res.branches || []);
      }
    } catch (err) {
      console.error('Error loading branches:', err);
    } finally {
      setLoadingBranches(false);
    }
  };

  useEffect(() => {
    if (subTab === 'branches') {
      loadBranches();
    }
  }, [subTab, effectiveCompany]);

  const handleOpenAddBranch = () => {
    setEditingBranch(null);
    setBranchFormData({
      branchName: '',
      branchCode: '',
      customCode: '',
      locationType: 'Branch Office',
      address: '',
      city: '',
      state: '',
      pincode: '',
      gstin: '',
      phone: '',
      email: '',
      inchargeName: '',
      radiusMeters: 200,
      isActive: true
    });
    setBranchModalError(null);
    setShowBranchModal(true);
  };

  const handleOpenEditBranch = (br) => {
    setEditingBranch(br);
    setBranchFormData({
      branchName: br.branch_name || '',
      branchCode: br.branch_code || br.id || '',
      customCode: br.custom_code || br.legacy_code || '',
      locationType: br.location_type || 'Branch Office',
      address: br.address || '',
      city: br.city || '',
      state: br.state || '',
      pincode: br.pincode || '',
      gstin: br.gstin || '',
      phone: br.phone || '',
      email: br.email || '',
      inchargeName: br.incharge_name || '',
      radiusMeters: br.radius_meters || 200,
      isActive: br.is_active !== false
    });
    setBranchModalError(null);
    setShowBranchModal(true);
  };

  const handleSaveBranch = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!branchFormData.branchName.trim()) {
      setBranchModalError('Branch Name is required!');
      return;
    }

    setSavingBranch(true);
    setBranchModalError(null);

    try {
      const res = await saveTenantBranch({
        id: editingBranch?.id || null,
        company: effectiveCompany,
        branchName: branchFormData.branchName,
        branchCode: branchFormData.branchCode,
        customCode: branchFormData.customCode,
        legacyCode: branchFormData.customCode,
        locationType: branchFormData.locationType,
        address: branchFormData.address,
        city: branchFormData.city,
        state: branchFormData.state,
        pincode: branchFormData.pincode,
        gstin: branchFormData.gstin,
        phone: branchFormData.phone,
        email: branchFormData.email,
        inchargeName: branchFormData.inchargeName,
        radiusMeters: branchFormData.radiusMeters,
        isActive: branchFormData.isActive
      });

      if (res.success) {
        setShowBranchModal(false);
        await loadBranches();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('tenant_branches_updated', { detail: { company: effectiveCompany } }));
        }
      } else {
        setBranchModalError(res.error || 'Failed to save branch.');
      }
    } catch (err) {
      setBranchModalError(err.message || 'An error occurred.');
    } finally {
      setSavingBranch(false);
    }
  };

  const handleDeleteBranch = async (branchId, branchName) => {
    if (!(await crmConfirm(`Are you sure you want to remove branch "${branchName}"?`))) {
      return;
    }
    try {
      const res = await deleteTenantBranch(branchId, effectiveCompany);
      if (res.success) {
        await loadBranches();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('tenant_branches_updated', { detail: { company: effectiveCompany } }));
        }
      }
    } catch (err) {
      console.error('Delete branch error:', err);
    }
  };

  const filteredBranches = useMemo(() => {
    return branches.filter(b => {
      const matchesSearch = !branchSearch ||
        (b.branch_name && b.branch_name.toLowerCase().includes(branchSearch.toLowerCase())) ||
        (b.branch_code && b.branch_code.toLowerCase().includes(branchSearch.toLowerCase())) ||
        (b.custom_code && b.custom_code.toLowerCase().includes(branchSearch.toLowerCase())) ||
        (b.legacy_code && b.legacy_code.toLowerCase().includes(branchSearch.toLowerCase())) ||
        (b.city && b.city.toLowerCase().includes(branchSearch.toLowerCase())) ||
        (b.incharge_name && b.incharge_name.toLowerCase().includes(branchSearch.toLowerCase()));

      const matchesType = branchTypeFilter === 'ALL' || b.location_type === branchTypeFilter;
      return matchesSearch && matchesType;
    });
  }, [branches, branchSearch, branchTypeFilter]);

  // View mode preference: 'tiles' | 'table'
  const [branchViewMode, setBranchViewMode] = useTableViewPreference('crm_branch_view_mode', { desktopKey: 'crm_branch_view_mode_desktop' });

  // Draggable column resize hook for Table View
  const DEFAULT_BRANCH_COL_WIDTHS = {
    sr: 50,
    name: 240,
    uid: 165,
    code: 110,
    type: 140,
    location: 210,
    incharge: 180,
    gstin: 150,
    actions: 130
  };

  const MIN_BRANCH_COL_WIDTHS = {
    sr: 40,
    name: 150,
    uid: 130,
    code: 80,
    type: 100,
    location: 140,
    incharge: 120,
    gstin: 110,
    actions: 110
  };

  const {
    colWidths,
    resizingCol,
    handleResizeStart,
    resetColWidth
  } = useTableColumnResize('crm_branch_table_widths', DEFAULT_BRANCH_COL_WIDTHS, MIN_BRANCH_COL_WIDTHS);

  // Unified Standard Table Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}').defaultPageSize;
      return saved === 'All' ? 100000 : Math.max(1, parseInt(saved, 10) || 25);
    } catch { return 25; }
  });

  // Auto reset to page 1 on search or filter change
  useEffect(() => {
    setCurrentPage(1);
  }, [branchSearch, branchTypeFilter]);

  const totalRecords = filteredBranches.length;
  const startIndex = (currentPage - 1) * pageSize;
  const paginatedBranches = useMemo(() => {
    return filteredBranches.slice(startIndex, startIndex + pageSize);
  }, [filteredBranches, startIndex, pageSize]);

  return (
    <div data-settings-page="" className="min-w-0 w-full box-border">
      {/* Header */}
      <div className="mb-3.5 md:mb-5">
        <h2 className="m-0 mb-1 text-ink flex items-center gap-2.5 md:gap-3 text-base md:text-[1.4rem] font-bold">
          <Building2 size={24} className="text-accent shrink-0" />
          Business Profile & Branch Locations
        </h2>
        <p className="hidden md:block m-0 text-muted text-[0.86rem]">
          Manage your parent organization branding, legal details, and multi-location branch offices / plants.
        </p>
        {subTab === 'branches' && <SubscriptionEntry role={billingRole} access={billingAccess} section="store">
          {branches.filter(b => b.is_active === true).length} active · Branch packs
        </SubscriptionEntry>}
      </div>

      {/* Sub-Tab Navigation Bar */}
      <div className="mb-4 md:mb-6">
        <div className="crm-saas-pill-track max-w-full flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap">
          <button
            type="button"
            onClick={() => handleSwitchSubTab('profile')}
            className={`shrink-0 whitespace-nowrap border-0 rounded-lg px-3 md:px-4 py-2 text-[0.8125rem] md:text-[0.875rem] inline-flex items-center gap-2 cursor-pointer transition-colors ${
              subTab === 'profile'
                ? 'bg-surface text-accent font-bold shadow-[var(--shadow-card)]'
                : 'bg-transparent text-muted font-medium hover:text-ink hover:bg-surface/60'
            }`}
          >
            <Building size={16} />
            Head Office & Branding
          </button>

          <button
            type="button"
            onClick={() => handleSwitchSubTab('branches')}
            className={`shrink-0 whitespace-nowrap border-0 rounded-lg px-3 md:px-4 py-2 text-[0.8125rem] md:text-[0.875rem] inline-flex items-center gap-2 cursor-pointer transition-colors ${
              subTab === 'branches'
                ? 'bg-surface text-accent font-bold shadow-[var(--shadow-card)]'
                : 'bg-transparent text-muted font-medium hover:text-ink hover:bg-surface/60'
            }`}
          >
            <MapPin size={16} />
            Branch Offices & Plants
            {branches.length > 0 && (
              <span
                className={`px-2 py-0.5 rounded-full text-[0.72rem] font-extrabold tabular-nums ${
                  subTab === 'branches' ? 'bg-accent text-white' : 'bg-line text-muted'
                }`}
              >
                {branches.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* TAB 1: HEAD OFFICE & BRANDING */}
      {subTab === 'profile' && (
        <div className="flex flex-col gap-3.5 md:gap-6">
          {saveMessage && (
            <div className="px-4 py-3 bg-emerald-500/10 border border-solid border-emerald-500/30 rounded-xl text-[var(--spc-view-success)] text-[0.85rem] flex items-center gap-2">
              <CheckCircle2 size={16} className="shrink-0" />
              {saveMessage}
            </div>
          )}

          <ErrorBoundary fallback={<p role="status" className="m-0 text-muted text-sm">Profile photo settings are temporarily unavailable.</p>}>
            <ProfilePhotoPolicy />
          </ErrorBoundary>

          {/* Logo Upload Section */}
          <div className="crm-saas-card bg-view-surface p-3 md:p-6">
            <h3 className="m-0 mb-3 md:mb-4 text-[0.95rem] md:text-[1.05rem] font-bold text-ink">
              Company Logo & Branding
            </h3>
            <div className="flex items-center gap-4 md:gap-8 flex-wrap">
              <div className="w-16 h-16 text-2xl md:w-[90px] md:h-[90px] rounded-full bg-accent/10 border border-solid border-accent/20 flex items-center justify-center text-accent md:text-[2rem] font-bold shrink-0">
                {formData.companyName.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <p className="m-0 mb-3.5 text-[0.85rem] text-muted max-w-[380px] leading-relaxed">
                  This logo is displayed on the login screen, top navigation bar, and generated proforma/tax invoices. Recommended size: 256x256px.
                </p>
                <button
                  type="button"
                  className="crm-saas-btn-secondary border border-solid border-line px-4.5 py-2 text-[0.82rem] inline-flex items-center gap-2 cursor-pointer"
                >
                  <Upload size={14} />
                  Upload New Logo
                </button>
              </div>
            </div>
          </div>

          {/* Company Details Section */}
          <div className="crm-saas-card bg-view-surface p-3 md:p-6">
            <h3 className="m-0 mb-3.5 md:mb-5 text-[0.95rem] md:text-[1.05rem] font-bold text-ink">
              Headquarters Legal & Tax Details
            </h3>

            <div className="flex flex-col gap-4.5">
              <div>
                <label className="block text-[0.82rem] font-semibold text-muted mb-1.5">
                  Company Legal Entity Name
                </label>
                <div className="relative">
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 text-view-muted pointer-events-none flex">
                    <Building2 size={16} />
                  </div>
                  <input
                    className="crm-saas-input w-full py-2.5 pr-4 pl-10 border border-solid border-line text-[0.88rem]"
                    type="text"
                    value={formData.companyName}
                    onChange={(e) => setFormData({ ...formData, companyName: e.target.value })}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[0.82rem] font-semibold text-muted mb-1.5">
                  Registered Head Office Address
                </label>
                <div className="relative">
                  <div className="absolute left-3 top-3 text-view-muted pointer-events-none flex">
                    <MapPin size={16} />
                  </div>
                  <textarea
                    className="crm-saas-input w-full py-2.5 pr-4 pl-10 border border-solid border-line text-[0.88rem] resize-y"
                    rows={3}
                    value={formData.address}
                    onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,260px),1fr))] gap-4">
                <div>
                  <label className="block text-[0.82rem] font-semibold text-muted mb-1.5">
                    Head Office GSTIN / Tax ID
                  </label>
                  <div className="relative">
                    <div className="absolute left-3 top-1/2 -translate-y-1/2 text-view-muted pointer-events-none flex">
                      <FileText size={16} />
                    </div>
                    <input
                      className="crm-saas-input w-full py-2.5 pr-4 pl-10 border border-solid border-line text-[0.88rem] uppercase font-mono tabular-nums"
                      type="text"
                      value={formData.gstin}
                      onChange={(e) => setFormData({ ...formData, gstin: e.target.value })}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[0.82rem] font-semibold text-muted mb-1.5">
                    Corporate Website
                  </label>
                  <div className="relative">
                    <div className="absolute left-3 top-1/2 -translate-y-1/2 text-view-muted pointer-events-none flex">
                      <Globe size={16} />
                    </div>
                    <input
                      className="crm-saas-input w-full py-2.5 pr-4 pl-10 border border-solid border-line text-[0.88rem]"
                      type="text"
                      placeholder="https://example.com"
                      value={formData.website}
                      onChange={(e) => setFormData({ ...formData, website: e.target.value })}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end mt-2">
            <button
              type="button"
              className="crm-saas-btn-primary w-full sm:w-auto justify-center border-0 px-7 py-2.5 text-[0.9rem] inline-flex items-center gap-2 cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
              onClick={handleSaveProfile}
              disabled={loading}
            >
              <Save size={16} />
              {loading ? 'Saving...' : 'Save Profile Changes'}
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: BRANCH OFFICES & PLANTS */}
      {subTab === 'branches' && (
        <div>
          {/* Top Control Bar */}
          <div data-panel-toolbar="" className="flex justify-between items-center flex-wrap gap-2.5 md:gap-3 mb-4 md:mb-5">
            <div className="flex items-center gap-2 md:gap-2.5 flex-1 min-w-0 w-full sm:w-auto sm:min-w-[260px] flex-wrap">
              <div className="relative w-full sm:max-w-[340px]">
                <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                <input
                  className="crm-saas-input w-full py-2 pr-3 pl-8 border border-solid border-line text-[0.82rem]"
                  type="text"
                  placeholder="Search branch name, code, city..."
                  value={branchSearch}
                  onChange={(e) => setBranchSearch(e.target.value)}
                />
              </div>

              <select
                className="crm-saas-input w-full sm:w-auto min-w-0 px-2.5 py-2 border border-solid border-line text-[0.82rem] font-semibold"
                value={branchTypeFilter}
                onChange={(e) => setBranchTypeFilter(e.target.value)}
              >
                <option value="ALL">All Types</option>
                {LOCATION_TYPES.map(t => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2 md:gap-2.5 w-full sm:w-auto justify-between sm:justify-start flex-wrap">
              <TableViewToggle view={branchViewMode} onChange={setBranchViewMode} />

              <button
                className="crm-saas-btn-primary border-0 px-4.5 py-2 text-[0.85rem] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                type="button"
                onClick={handleOpenAddBranch}
              >
                <Plus size={16} />
                Add New Branch
              </button>
            </div>
          </div>

          {/* Branch Content */}
          {loadingBranches ? (
            <div className="p-12 text-center text-view-muted text-[0.9rem]">
              Loading branches...
            </div>
          ) : filteredBranches.length === 0 ? (
            <div className="p-12 text-center bg-canvas rounded-xl border border-dashed border-line-strong">
              <MapPin size={36} className="text-muted mx-auto mb-2 block" />
              <h4 className="m-0 mb-1.5 text-ink font-bold">No branches found</h4>
              <p className="m-0 text-[0.82rem] text-muted">
                Click &quot;+ Add New Branch&quot; to create branch offices, factories, or warehouses for {effectiveCompany}.
              </p>
            </div>
          ) : branchViewMode === 'table' ? (
            <div>
              <div className="w-full overflow-auto max-h-[clamp(16rem,60dvh,56rem)] border border-solid border-line rounded-xl bg-surface shadow-[var(--shadow-card)]">
                <table
                  data-column-resize-managed="true"
                  className="w-full table-fixed border-collapse text-left text-[0.82rem]"
                  style={{ minWidth: Object.keys(DEFAULT_BRANCH_COL_WIDTHS).reduce((sum, key) => sum + colWidths[key], 0) }}
                >
                  <thead>
                    <tr className="bg-raised">
                      <th
                        className="sticky top-0 z-10 bg-raised px-2.5 py-3 text-center font-bold text-muted border-b border-solid border-line shadow-[inset_0_-1px_0_var(--border-light)] whitespace-nowrap"
                        style={{ width: colWidths.sr }}
                      >
                        <div className="relative flex items-center justify-center">
                          <span>#</span>
                          <ColumnResizer colKey="sr" isResizing={resizingCol === 'sr'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                        </div>
                      </th>
                      <th
                        className="sticky top-0 z-10 bg-raised px-3.5 py-3 font-bold text-muted border-b border-solid border-line shadow-[inset_0_-1px_0_var(--border-light)] whitespace-nowrap"
                        style={{ width: colWidths.name }}
                      >
                        <div className="relative flex items-center justify-between">
                          <span>Branch / Plant Name</span>
                          <ColumnResizer colKey="name" isResizing={resizingCol === 'name'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                        </div>
                      </th>
                      <th
                        className="sticky top-0 z-10 bg-raised px-3.5 py-3 font-bold text-muted border-b border-solid border-line shadow-[inset_0_-1px_0_var(--border-light)] whitespace-nowrap"
                        style={{ width: colWidths.uid }}
                      >
                        <div className="relative flex items-center justify-between">
                          <span>System Branch UID</span>
                          <ColumnResizer colKey="uid" isResizing={resizingCol === 'uid'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                        </div>
                      </th>
                      <th
                        className="sticky top-0 z-10 bg-raised px-3.5 py-3 font-bold text-muted border-b border-solid border-line shadow-[inset_0_-1px_0_var(--border-light)] whitespace-nowrap"
                        style={{ width: colWidths.code }}
                      >
                        <div className="relative flex items-center justify-between">
                          <span>Custom Code</span>
                          <ColumnResizer colKey="code" isResizing={resizingCol === 'code'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                        </div>
                      </th>
                      <th
                        className="sticky top-0 z-10 bg-raised px-3.5 py-3 font-bold text-muted border-b border-solid border-line shadow-[inset_0_-1px_0_var(--border-light)] whitespace-nowrap"
                        style={{ width: colWidths.type }}
                      >
                        <div className="relative flex items-center justify-between">
                          <span>Location Type</span>
                          <ColumnResizer colKey="type" isResizing={resizingCol === 'type'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                        </div>
                      </th>
                      <th
                        className="sticky top-0 z-10 bg-raised px-3.5 py-3 font-bold text-muted border-b border-solid border-line shadow-[inset_0_-1px_0_var(--border-light)] whitespace-nowrap"
                        style={{ width: colWidths.location }}
                      >
                        <div className="relative flex items-center justify-between">
                          <span>City & Address</span>
                          <ColumnResizer colKey="location" isResizing={resizingCol === 'location'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                        </div>
                      </th>
                      <th
                        className="sticky top-0 z-10 bg-raised px-3.5 py-3 font-bold text-muted border-b border-solid border-line shadow-[inset_0_-1px_0_var(--border-light)] whitespace-nowrap"
                        style={{ width: colWidths.incharge }}
                      >
                        <div className="relative flex items-center justify-between">
                          <span>Incharge & Contact</span>
                          <ColumnResizer colKey="incharge" isResizing={resizingCol === 'incharge'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                        </div>
                      </th>
                      <th
                        className="sticky top-0 z-10 bg-raised px-3.5 py-3 font-bold text-muted border-b border-solid border-line shadow-[inset_0_-1px_0_var(--border-light)] whitespace-nowrap"
                        style={{ width: colWidths.gstin }}
                      >
                        <div className="relative flex items-center justify-between">
                          <span>GSTIN</span>
                          <ColumnResizer colKey="gstin" isResizing={resizingCol === 'gstin'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                        </div>
                      </th>
                      <th
                        className="sticky top-0 z-10 bg-raised px-3.5 py-3 text-right font-bold text-muted border-b border-solid border-line shadow-[inset_0_-1px_0_var(--border-light)] whitespace-nowrap min-w-[110px]"
                      >
                        <div className="relative flex items-center justify-end">
                          <span>Actions</span>
                        </div>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedBranches.map((br, index) => {
                      const IconComp = LOCATION_TYPES.find(t => t.id === br.location_type)?.icon || Building;
                      return (
                        <tr
                          key={br.id || br.branch_code}
                          className="border-b border-solid border-line transition-colors hover:bg-raised"
                        >
                          <td className="px-2.5 py-3 text-center text-view-muted font-semibold tabular-nums">
                            {startIndex + index + 1}
                          </td>
                          <td className="px-3.5 py-3">
                            <div className="flex items-center gap-2">
                              <div className="p-1.5 rounded-md bg-blue-500/10 text-accent flex shrink-0">
                                <IconComp size={15} />
                              </div>
                              <span className="font-bold text-ink">
                                {br.branch_name}
                              </span>
                            </div>
                          </td>
                          <td className="px-3.5 py-3">
                            <span className="text-[0.74rem] bg-view-raised text-view-text px-2 py-0.5 rounded font-bold font-mono border border-solid border-view-border inline-flex items-center gap-1 whitespace-nowrap tabular-nums">
                              <Lock size={10} className="text-muted shrink-0" />
                              {br.branch_code || br.id}
                            </span>
                          </td>
                          <td className="px-3.5 py-3">
                            {(br.custom_code || br.legacy_code) ? (
                              <span className="text-[0.74rem] bg-emerald-500/10 text-[var(--spc-view-success)] px-2 py-0.5 rounded font-bold font-mono border border-solid border-emerald-500/30 tabular-nums">
                                {br.custom_code || br.legacy_code}
                              </span>
                            ) : (
                              <span className="text-view-muted">-</span>
                            )}
                          </td>
                          <td className="px-3.5 py-3">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[0.72rem] font-bold border border-solid ${
                                br.location_type === 'Headquarters'
                                  ? 'bg-blue-500/10 text-[var(--spc-view-info)] border-blue-500/25'
                                  : 'bg-raised text-muted border-line'
                              }`}
                            >
                              {br.location_type}
                            </span>
                          </td>
                          <td className="px-3.5 py-3 text-muted">
                            {br.city ? (
                              <div className="flex items-center gap-1.5">
                                <MapPin size={12} className="text-muted shrink-0" />
                                <span>{br.city}{br.state ? `, ${br.state}` : ''}</span>
                              </div>
                            ) : (
                              <span className="text-view-muted">-</span>
                            )}
                          </td>
                          <td className="px-3.5 py-3 text-muted">
                            {br.incharge_name ? (
                              <div className="flex flex-col gap-0.5">
                                <span className="font-semibold text-ink">{br.incharge_name}</span>
                                {br.phone && <span className="text-[0.72rem] tabular-nums">{br.phone}</span>}
                              </div>
                            ) : br.phone ? (
                              <span className="tabular-nums">{br.phone}</span>
                            ) : (
                              <span className="text-view-muted">-</span>
                            )}
                          </td>
                          <td className={`px-3.5 py-3 text-muted tabular-nums ${br.gstin ? 'font-mono' : ''}`}>
                            {br.gstin || <span className="text-view-muted">-</span>}
                          </td>
                          <td className="px-3.5 py-3 text-right">
                            <div className="flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenEditBranch(br)}
                                title="Edit Branch"
                                className="crm-saas-btn-secondary border border-solid border-line px-2 py-1 rounded-md cursor-pointer text-[0.75rem] font-semibold inline-flex items-center gap-1"
                              >
                                <Edit3 size={12} /> Edit
                              </button>
                              {br.location_type !== 'Headquarters' && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteBranch(br.id, br.branch_name)}
                                  title="Remove Branch"
                                  className="px-2 py-1 rounded-md border border-solid border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 cursor-pointer text-[0.75rem] font-semibold text-[var(--spc-view-danger)] inline-flex items-center gap-1 transition-colors"
                                >
                                  <Trash2 size={12} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mt-3.5">
                <StandardTablePagination
                  currentPage={currentPage}
                  totalRecords={totalRecords}
                  pageSize={pageSize}
                  onPageChange={setCurrentPage}
                  onPageSizeChange={(newSize) => {
                    setPageSize(newSize);
                    setCurrentPage(1);
                  }}
                />
              </div>
            </div>
          ) : (
            <div>
              <div className={`${tileStyles.customGrid} grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-4`}>
                {paginatedBranches.map((br) => {
                  const IconComp = LOCATION_TYPES.find(t => t.id === br.location_type)?.icon || Building;
                  return (
                    <div
                      key={br.id || br.branch_code}
                      className={`${tileStyles.customCard} crm-saas-card crm-saas-card-interactive bg-view-surface p-3 md:p-5 flex flex-col justify-between`}
                    >
                      <div>
                        {/* Top Header */}
                        <div data-panel-toolbar="" className={`${tileStyles.customWrap} flex justify-between items-start gap-2 mb-2.5`}>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <IconComp size={16} className="text-accent shrink-0" />
                              <h4 className="m-0 text-[0.96rem] font-bold text-ink">
                                {br.branch_name}
                              </h4>
                            </div>
                            <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                              <span
                                className="text-[0.72rem] bg-view-raised text-view-text px-1.5 py-0.5 rounded font-bold font-mono border border-solid border-view-border inline-flex items-center gap-1 tabular-nums"
                                title="SaaS System Branch UID (Protected)"
                              >
                                <Lock size={10} className="text-muted shrink-0" />
                                {br.branch_code || br.id}
                              </span>
                              {(br.custom_code || br.legacy_code) && (
                                <span
                                  className="text-[0.72rem] bg-emerald-500/10 text-[var(--spc-view-success)] px-1.5 py-0.5 rounded font-bold font-mono border border-solid border-emerald-500/30 tabular-nums"
                                  title="Tenant Custom Branch Code"
                                >
                                  Code: {br.custom_code || br.legacy_code}
                                </span>
                              )}
                            </div>
                          </div>

                          <span
                            className={`px-2 py-0.5 rounded-full text-[0.72rem] font-bold border border-solid shrink-0 ${
                              br.location_type === 'Headquarters'
                                ? 'bg-blue-500/10 text-[var(--spc-view-info)] border-blue-500/25'
                                : 'bg-raised text-muted border-line'
                            }`}
                          >
                            {br.location_type}
                          </span>
                        </div>

                        {/* Details */}
                        <div className="text-[0.78rem] text-muted flex flex-col gap-1.5 my-2.5">
                          {br.address && (
                            <div className="flex items-start gap-1.5">
                              <MapPin size={13} className="shrink-0 mt-0.5" />
                              <span>{br.address}{br.city ? `, ${br.city}` : ''}{br.state ? `, ${br.state}` : ''}{br.pincode ? ` - ${br.pincode}` : ''}</span>
                            </div>
                          )}

                          {br.gstin && (
                            <div className="flex items-center gap-1.5">
                              <FileText size={13} className="shrink-0" />
                              <span>GSTIN: <strong className="font-mono tabular-nums text-ink">{br.gstin}</strong></span>
                            </div>
                          )}

                          {br.incharge_name && (
                            <div className="flex items-center gap-1.5">
                              <User size={13} className="shrink-0" />
                              <span>Incharge: <strong className="text-ink">{br.incharge_name}</strong></span>
                            </div>
                          )}

                          {br.phone && (
                            <div className="flex items-center gap-1.5">
                              <Phone size={13} className="shrink-0" />
                              <span className="tabular-nums">{br.phone}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Bottom Actions */}
                      <div className={`${tileStyles.customActions} flex justify-end gap-2 border-t border-solid border-line pt-3 mt-2`}>
                        <button
                          type="button"
                          onClick={() => handleOpenEditBranch(br)}
                          className="crm-saas-btn-secondary border border-solid border-line px-2.5 py-1.5 rounded-md cursor-pointer text-[0.75rem] font-semibold inline-flex items-center gap-1"
                        >
                          <Edit3 size={12} /> Edit
                        </button>

                        {br.location_type !== 'Headquarters' && (
                          <button
                            type="button"
                            onClick={() => handleDeleteBranch(br.id, br.branch_name)}
                            className="px-2.5 py-1.5 rounded-md border border-solid border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 cursor-pointer text-[0.75rem] font-semibold text-[var(--spc-view-danger)] inline-flex items-center gap-1 transition-colors"
                          >
                            <Trash2 size={12} /> Remove
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-5">
                <StandardTablePagination
                  currentPage={currentPage}
                  totalRecords={totalRecords}
                  pageSize={pageSize}
                  onPageChange={setCurrentPage}
                  onPageSizeChange={(newSize) => {
                    setPageSize(newSize);
                    setCurrentPage(1);
                  }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* MODAL: ADD / EDIT BRANCH */}
      {showBranchModal && (
        <div className="crm-saas-modal-backdrop z-[100000]">
          <div data-panel-dialog="" className="crm-saas-modal card p-3.5 md:p-7 w-full max-w-[580px] max-h-[90vh] overflow-y-auto bg-view-surface">
            <div data-panel-toolbar="" className="flex justify-between items-center border-b border-solid border-line pb-3 mb-5">
              <h3 className="m-0 text-[1.15rem] font-extrabold text-ink flex items-center gap-2">
                <MapPin size={20} className="text-accent shrink-0" />
                {editingBranch ? 'Edit Branch Location' : 'Add New Branch / Plant Location'}
              </h3>
              <button
                type="button"
                onClick={() => setShowBranchModal(false)}
                className="bg-transparent border-0 cursor-pointer text-view-muted hover:text-ink p-1 rounded-md inline-flex transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {branchModalError && (
              <div className="px-3.5 py-2.5 bg-rose-500/10 border border-solid border-rose-500/30 rounded-lg text-[var(--spc-view-danger)] text-[0.8rem] mb-4">
                {branchModalError}
              </div>
            )}

            {/* Top SaaS Level Managed Identifiers Banner (Locked / Read-Only) */}
            <div className="bg-raised border border-solid border-view-border rounded-xl px-4 py-3.5 mb-4 flex flex-col gap-2">
              <div data-panel-toolbar="" className="flex justify-between items-center flex-wrap gap-2">
                <div className="flex items-center gap-1.5">
                  <ShieldCheck size={16} className="text-accent shrink-0" />
                  <span className="text-[0.74rem] font-extrabold text-view-text uppercase tracking-[0.04em]">
                    SaaS Level Managed Identifiers
                  </span>
                </div>
                <span className="text-[0.68rem] bg-emerald-500/10 text-[var(--spc-view-success)] border border-solid border-emerald-500/30 px-2 py-0.5 rounded-full font-bold inline-flex items-center gap-1">
                  <Lock size={10} /> Locked / System Managed
                </span>
              </div>

              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,130px),1fr))] gap-2.5 mt-0.5">
                <div className="bg-view-surface px-2.5 py-1.5 rounded-lg border border-solid border-view-border">
                  <span className="text-[0.66rem] text-view-muted block font-semibold">Tenant Code</span>
                  <span className="text-[0.85rem] font-mono font-extrabold text-view-text tabular-nums">
                    {editingBranch?.tenant_code || (branches[0]?.tenant_code || 'TNT00002')}
                  </span>
                </div>

                <div className="bg-view-surface px-2.5 py-1.5 rounded-lg border border-solid border-view-border">
                  <span className="text-[0.66rem] text-view-muted block font-semibold">System Branch UID</span>
                  <span className="text-[0.85rem] font-mono font-extrabold text-accent tabular-nums">
                    {editingBranch?.branch_code || editingBranch?.id || '(Auto-assigned on save)'}
                  </span>
                </div>

                <div className="bg-view-surface px-2.5 py-1.5 rounded-lg border border-solid border-view-border">
                  <span className="text-[0.66rem] text-view-muted block font-semibold">Tenant Company</span>
                  <span className="text-[0.82rem] font-bold text-view-text truncate block">
                    {effectiveCompany}
                  </span>
                </div>
              </div>
            </div>

            <form onSubmit={handleSaveBranch} className="flex flex-col gap-4">
              <div data-form-grid="" className="grid grid-cols-1 md:grid-cols-[1.4fr_1fr] gap-3">
                <div>
                  <label className="block text-[0.78rem] font-bold text-view-text mb-1.5">
                    Branch / Location Name *
                  </label>
                  <input
                    className="crm-saas-input w-full px-3 py-2 border border-solid border-view-border text-[0.85rem]"
                    type="text"
                    required
                    value={branchFormData.branchName}
                    onChange={(e) => setBranchFormData({ ...branchFormData, branchName: e.target.value })}
                    placeholder="e.g. Mumbai Regional Office"
                  />
                </div>

                <div>
                  <label className="block text-[0.78rem] font-bold text-view-text mb-1.5" title="Tenant internal custom branch code (e.g. NSMLR, NSTLP, HQ-01)">
                    Branch Code <span className="font-normal text-view-muted text-[0.72rem]">(Custom / Alias)</span>
                  </label>
                  <input
                    className="crm-saas-input w-full px-3 py-2 border border-solid border-view-border text-[0.85rem] uppercase font-semibold font-mono tabular-nums"
                    type="text"
                    value={branchFormData.customCode}
                    onChange={(e) => setBranchFormData({ ...branchFormData, customCode: e.target.value.toUpperCase() })}
                    placeholder="e.g. NSMLR, HQ-01"
                  />
                  <span className="text-[0.68rem] text-view-muted block mt-0.5">
                    Tenant apne anusar code set kar sakta hai
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-[0.78rem] font-bold text-view-text mb-1.5">
                  Location Type
                </label>
                <select
                  className="crm-saas-input w-full px-3 py-2 border border-solid border-view-border text-[0.85rem]"
                  value={branchFormData.locationType}
                  onChange={(e) => setBranchFormData({ ...branchFormData, locationType: e.target.value })}
                >
                  {LOCATION_TYPES.map(t => (
                    <option key={t.id} value={t.id}>{t.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[0.78rem] font-bold text-view-text mb-1.5">
                  Street Address
                </label>
                <textarea
                  className="crm-saas-input w-full px-3 py-2 border border-solid border-view-border text-[0.85rem] resize-y"
                  rows={2}
                  value={branchFormData.address}
                  onChange={(e) => setBranchFormData({ ...branchFormData, address: e.target.value })}
                  placeholder="Plot/Office #, Industrial Area, Landmark"
                />
              </div>

              <div data-form-grid="" className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[0.78rem] font-bold text-view-text mb-1.5">
                    City
                  </label>
                  <input
                    className="crm-saas-input w-full px-3 py-2 border border-solid border-view-border text-[0.85rem]"
                    type="text"
                    value={branchFormData.city}
                    onChange={(e) => setBranchFormData({ ...branchFormData, city: e.target.value })}
                    placeholder="Mumbai"
                  />
                </div>

                <div>
                  <label className="block text-[0.78rem] font-bold text-view-text mb-1.5">
                    State
                  </label>
                  <input
                    className="crm-saas-input w-full px-3 py-2 border border-solid border-view-border text-[0.85rem]"
                    type="text"
                    value={branchFormData.state}
                    onChange={(e) => setBranchFormData({ ...branchFormData, state: e.target.value })}
                    placeholder="Maharashtra"
                  />
                </div>

                <div>
                  <label className="block text-[0.78rem] font-bold text-view-text mb-1.5">
                    PIN Code
                  </label>
                  <input
                    className="crm-saas-input w-full px-3 py-2 border border-solid border-view-border text-[0.85rem] tabular-nums"
                    type="text"
                    value={branchFormData.pincode}
                    onChange={(e) => setBranchFormData({ ...branchFormData, pincode: e.target.value })}
                    placeholder="400001"
                  />
                </div>
              </div>

              <div data-form-grid="" className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr] gap-3">
                <div>
                  <label className="block text-[0.78rem] font-bold text-view-text mb-1.5">
                    Branch Specific GSTIN (Optional)
                  </label>
                  <input
                    className="crm-saas-input w-full px-3 py-2 border border-solid border-view-border text-[0.85rem] uppercase font-mono tabular-nums"
                    type="text"
                    value={branchFormData.gstin}
                    onChange={(e) => setBranchFormData({ ...branchFormData, gstin: e.target.value })}
                    placeholder="27AABCU9603R1ZM"
                  />
                </div>

                <div>
                  <label className="block text-[0.78rem] font-bold text-view-text mb-1.5">
                    Branch Incharge / Manager
                  </label>
                  <input
                    className="crm-saas-input w-full px-3 py-2 border border-solid border-view-border text-[0.85rem]"
                    type="text"
                    value={branchFormData.inchargeName}
                    onChange={(e) => setBranchFormData({ ...branchFormData, inchargeName: e.target.value })}
                    placeholder="e.g. Ramesh Patil"
                  />
                </div>
              </div>

              <div data-form-grid="" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[0.78rem] font-bold text-view-text mb-1.5">
                    Phone / Mobile
                  </label>
                  <input
                    className="crm-saas-input w-full px-3 py-2 border border-solid border-view-border text-[0.85rem] tabular-nums"
                    type="text"
                    value={branchFormData.phone}
                    onChange={(e) => setBranchFormData({ ...branchFormData, phone: e.target.value })}
                    placeholder="+91 98200XXXXX"
                  />
                </div>

                <div>
                  <label className="block text-[0.78rem] font-bold text-view-text mb-1.5">
                    Branch Email
                  </label>
                  <input
                    className="crm-saas-input w-full px-3 py-2 border border-solid border-view-border text-[0.85rem]"
                    type="email"
                    value={branchFormData.email}
                    onChange={(e) => setBranchFormData({ ...branchFormData, email: e.target.value })}
                    placeholder="mumbai@example.com"
                  />
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex justify-end gap-2 border-t border-solid border-line pt-4 mt-2">
                <button
                  type="button"
                  onClick={() => setShowBranchModal(false)}
                  className="crm-saas-btn-secondary border border-solid border-line px-4 py-2 text-[0.82rem] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  className="crm-saas-btn-primary border-0 px-5.5 py-2 text-[0.85rem] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-65 disabled:cursor-not-allowed"
                  type="submit"
                  disabled={savingBranch}
                >
                  <Save size={15} />
                  {savingBranch ? 'Saving...' : (editingBranch ? 'Update Branch' : 'Create Branch')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
