'use client';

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

const LOCATION_TYPES = [
  { id: 'Headquarters', label: 'Headquarters / Main Office', icon: Building },
  { id: 'Branch Office', label: 'Branch Office / Regional Hub', icon: Briefcase },
  { id: 'Factory / Plant', label: 'Factory / Manufacturing Plant', icon: Factory },
  { id: 'Warehouse / Godown', label: 'Warehouse / Distribution Center', icon: Warehouse },
  { id: 'Sales Territory', label: 'Sales Office / Territory Hub', icon: Compass }
];

export default function BusinessProfile({ userCompany = '' }) {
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
    if (!window.confirm(`Are you sure you want to remove branch "${branchName}"?`)) {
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
  const [pageSize, setPageSize] = useState(15);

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
    <div style={{ width: '100%', boxSizing: 'border-box' }}>
      {/* Header */}
      <div style={{ marginBottom: '1.25rem' }}>
        <h2 style={{ color: 'var(--text-primary)', marginTop: 0, display: 'flex', alignItems: 'center', gap: '0.75rem', fontSize: '1.4rem' }}>
          <Building2 size={24} color="var(--accent-color)" />
          Business Profile & Branch Locations
        </h2>
        <p style={{ color: 'var(--text-secondary)', margin: 0, fontSize: '0.86rem' }}>
          Manage your parent organization branding, legal details, and multi-location branch offices / plants.
        </p>
      </div>

      {/* Sub-Tab Navigation Bar */}
      <div style={{
        display: 'flex',
        gap: '0.5rem',
        borderBottom: '2px solid var(--border-light)',
        marginBottom: '1.5rem',
        paddingBottom: '2px'
      }}>
        <button
          type="button"
          onClick={() => handleSwitchSubTab('profile')}
          style={{
            padding: '0.65rem 1.25rem',
            border: 'none',
            background: 'none',
            cursor: 'pointer',
            fontSize: '0.9rem',
            fontWeight: subTab === 'profile' ? 700 : 500,
            color: subTab === 'profile' ? 'var(--accent-color)' : 'var(--text-secondary)',
            borderBottom: subTab === 'profile' ? '3px solid var(--accent-color)' : '3px solid transparent',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            marginBottom: '-4px'
          }}
        >
          <Building size={16} />
          Head Office & Branding
        </button>

        <button
          type="button"
          onClick={() => handleSwitchSubTab('branches')}
          style={{
            padding: '0.65rem 1.25rem',
            border: 'none',
            background: 'none',
            cursor: 'pointer',
            fontSize: '0.9rem',
            fontWeight: subTab === 'branches' ? 700 : 500,
            color: subTab === 'branches' ? 'var(--accent-color)' : 'var(--text-secondary)',
            borderBottom: subTab === 'branches' ? '3px solid var(--accent-color)' : '3px solid transparent',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            marginBottom: '-4px'
          }}
        >
          <MapPin size={16} />
          Branch Offices & Plants
          {branches.length > 0 && (
            <span style={{
              background: subTab === 'branches' ? 'var(--accent-color)' : '#e2e8f0',
              color: subTab === 'branches' ? '#fff' : '#475569',
              padding: '1px 7px',
              borderRadius: '10px',
              fontSize: '0.72rem',
              fontWeight: 800
            }}>
              {branches.length}
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: HEAD OFFICE & BRANDING */}
      {subTab === 'profile' && (
        <div style={{ display: 'flex', gap: '1.5rem', flexDirection: 'column' }}>
          {saveMessage && (
            <div style={{ padding: '0.75rem 1rem', background: '#dcfce7', border: '1px solid #86efac', borderRadius: '8px', color: '#166534', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <CheckCircle2 size={16} />
              {saveMessage}
            </div>
          )}

          <ErrorBoundary fallback={<p role="status">Profile photo settings are temporarily unavailable.</p>}>
            <ProfilePhotoPolicy />
          </ErrorBoundary>

          {/* Logo Upload Section */}
          <div style={{ background: 'var(--bg-primary)', padding: '1.5rem', borderRadius: '12px', border: '1px solid var(--border-light)' }}>
            <h3 style={{ marginTop: 0, fontSize: '1.05rem', color: 'var(--text-primary)', marginBottom: '1rem' }}>
              Company Logo & Branding
            </h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: '2rem', flexWrap: 'wrap' }}>
              <div style={{ width: '90px', height: '90px', borderRadius: '50%', background: 'var(--th-filtered-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accent-color)', fontSize: '2rem', fontWeight: 'bold' }}>
                {formData.companyName.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '0.85rem', maxWidth: '380px' }}>
                  This logo is displayed on the login screen, top navigation bar, and generated proforma/tax invoices. Recommended size: 256x256px.
                </p>
                <button
                  type="button"
                  style={{ padding: '0.55rem 1.15rem', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '6px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)', fontWeight: 600, fontSize: '0.82rem' }}
                >
                  <Upload size={14} />
                  Upload New Logo
                </button>
              </div>
            </div>
          </div>

          {/* Company Details Section */}
          <div style={{ background: 'var(--bg-primary)', padding: '1.5rem', borderRadius: '12px', border: '1px solid var(--border-light)' }}>
            <h3 style={{ marginTop: 0, fontSize: '1.05rem', color: 'var(--text-primary)', marginBottom: '1.25rem' }}>
              Headquarters Legal & Tax Details
            </h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.4rem' }}>
                  Company Legal Entity Name
                </label>
                <div style={{ position: 'relative' }}>
                  <div style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }}>
                    <Building2 size={16} />
                  </div>
                  <input
                    type="text"
                    value={formData.companyName}
                    onChange={(e) => setFormData({ ...formData, companyName: e.target.value })}
                    style={{ width: '100%', padding: '0.65rem 1rem 0.65rem 2.5rem', border: '1px solid var(--border-light)', borderRadius: '6px', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '0.88rem' }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.4rem' }}>
                  Registered Head Office Address
                </label>
                <div style={{ position: 'relative' }}>
                  <div style={{ position: 'absolute', left: '12px', top: '12px', color: '#94a3b8' }}>
                    <MapPin size={16} />
                  </div>
                  <textarea
                    rows={3}
                    value={formData.address}
                    onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                    style={{ width: '100%', padding: '0.65rem 1rem 0.65rem 2.5rem', border: '1px solid var(--border-light)', borderRadius: '6px', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '0.88rem', resize: 'vertical' }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.4rem' }}>
                    Head Office GSTIN / Tax ID
                  </label>
                  <div style={{ position: 'relative' }}>
                    <div style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }}>
                      <FileText size={16} />
                    </div>
                    <input
                      type="text"
                      value={formData.gstin}
                      onChange={(e) => setFormData({ ...formData, gstin: e.target.value })}
                      style={{ width: '100%', padding: '0.65rem 1rem 0.65rem 2.5rem', border: '1px solid var(--border-light)', borderRadius: '6px', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '0.88rem', textTransform: 'uppercase' }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.4rem' }}>
                    Corporate Website
                  </label>
                  <div style={{ position: 'relative' }}>
                    <div style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }}>
                      <Globe size={16} />
                    </div>
                    <input
                      type="text"
                      placeholder="https://example.com"
                      value={formData.website}
                      onChange={(e) => setFormData({ ...formData, website: e.target.value })}
                      style={{ width: '100%', padding: '0.65rem 1rem 0.65rem 2.5rem', border: '1px solid var(--border-light)', borderRadius: '6px', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '0.88rem' }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.5rem' }}>
            <button
              onClick={handleSaveProfile}
              disabled={loading}
              style={{
                padding: '0.65rem 1.85rem', background: 'var(--accent-color)', color: 'white',
                border: 'none', borderRadius: '8px', cursor: loading ? 'not-allowed' : 'pointer',
                fontWeight: 600, fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.5rem',
                opacity: loading ? 0.7 : 1
              }}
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
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1.25rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flex: 1, minWidth: '260px' }}>
              <div style={{ position: 'relative', width: '100%', maxWidth: '340px' }}>
                <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                <input
                  type="text"
                  placeholder="Search branch name, code, city..."
                  value={branchSearch}
                  onChange={(e) => setBranchSearch(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.5rem 0.75rem 0.5rem 2rem',
                    borderRadius: '6px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-surface)',
                    fontSize: '0.82rem'
                  }}
                />
              </div>

              <select
                value={branchTypeFilter}
                onChange={(e) => setBranchTypeFilter(e.target.value)}
                style={{
                  padding: '0.5rem 0.65rem',
                  borderRadius: '6px',
                  border: '1px solid var(--border-light)',
                  background: 'var(--bg-surface)',
                  fontSize: '0.82rem',
                  fontWeight: 600
                }}
              >
                <option value="ALL">All Types</option>
                {LOCATION_TYPES.map(t => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
              <TableViewToggle view={branchViewMode} onChange={setBranchViewMode} />

              <button
                type="button"
                onClick={handleOpenAddBranch}
                style={{
                  padding: '0.55rem 1.15rem',
                  borderRadius: '6px',
                  border: 'none',
                  background: 'var(--accent-color)',
                  color: '#fff',
                  fontSize: '0.85rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <Plus size={16} />
                Add New Branch
              </button>
            </div>
          </div>

          {/* Branch Content */}
          {loadingBranches ? (
            <div style={{ padding: '3rem', textAlign: 'center', color: '#64748b', fontSize: '0.9rem' }}>
              Loading branches...
            </div>
          ) : filteredBranches.length === 0 ? (
            <div style={{ padding: '3rem', textAlign: 'center', background: 'var(--bg-primary)', borderRadius: '12px', border: '1px dashed var(--border-light)' }}>
              <MapPin size={36} color="#94a3b8" style={{ marginBottom: '0.5rem' }} />
              <h4 style={{ margin: '0 0 0.35rem 0', color: 'var(--text-primary)' }}>No branches found</h4>
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                Click "+ Add New Branch" to create branch offices, factories, or warehouses for {effectiveCompany}.
              </p>
            </div>
          ) : branchViewMode === 'table' ? (
            <div>
              <div style={{
                width: '100%',
                overflow: 'auto',
                maxHeight: 'calc(100vh - 310px)',
                minHeight: '380px',
                border: '1px solid var(--border-light, #e2e8f0)',
                borderRadius: '10px',
                background: 'var(--bg-surface, #ffffff)',
                boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
              }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.82rem' }}>
                  <thead>
                    <tr style={{ background: 'var(--bg-secondary, #f8fafc)' }}>
                      <th style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-secondary, #f8fafc)', padding: '0.75rem 0.65rem', textAlign: 'center', fontWeight: 700, color: 'var(--text-secondary, #475569)', borderBottom: '1px solid var(--border-light, #e2e8f0)', boxShadow: 'inset 0 -1px 0 var(--border-light, #e2e8f0)', width: colWidths.sr, whiteSpace: 'nowrap' }}>
                        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <span>#</span>
                          <ColumnResizer colKey="sr" isResizing={resizingCol === 'sr'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                        </div>
                      </th>
                      <th style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-secondary, #f8fafc)', padding: '0.75rem 0.85rem', fontWeight: 700, color: 'var(--text-secondary, #475569)', borderBottom: '1px solid var(--border-light, #e2e8f0)', boxShadow: 'inset 0 -1px 0 var(--border-light, #e2e8f0)', width: colWidths.name, whiteSpace: 'nowrap' }}>
                        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span>Branch / Plant Name</span>
                          <ColumnResizer colKey="name" isResizing={resizingCol === 'name'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                        </div>
                      </th>
                      <th style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-secondary, #f8fafc)', padding: '0.75rem 0.85rem', fontWeight: 700, color: 'var(--text-secondary, #475569)', borderBottom: '1px solid var(--border-light, #e2e8f0)', boxShadow: 'inset 0 -1px 0 var(--border-light, #e2e8f0)', width: colWidths.uid, whiteSpace: 'nowrap' }}>
                        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span>System Branch UID</span>
                          <ColumnResizer colKey="uid" isResizing={resizingCol === 'uid'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                        </div>
                      </th>
                      <th style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-secondary, #f8fafc)', padding: '0.75rem 0.85rem', fontWeight: 700, color: 'var(--text-secondary, #475569)', borderBottom: '1px solid var(--border-light, #e2e8f0)', boxShadow: 'inset 0 -1px 0 var(--border-light, #e2e8f0)', width: colWidths.code, whiteSpace: 'nowrap' }}>
                        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span>Custom Code</span>
                          <ColumnResizer colKey="code" isResizing={resizingCol === 'code'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                        </div>
                      </th>
                      <th style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-secondary, #f8fafc)', padding: '0.75rem 0.85rem', fontWeight: 700, color: 'var(--text-secondary, #475569)', borderBottom: '1px solid var(--border-light, #e2e8f0)', boxShadow: 'inset 0 -1px 0 var(--border-light, #e2e8f0)', width: colWidths.type, whiteSpace: 'nowrap' }}>
                        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span>Location Type</span>
                          <ColumnResizer colKey="type" isResizing={resizingCol === 'type'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                        </div>
                      </th>
                      <th style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-secondary, #f8fafc)', padding: '0.75rem 0.85rem', fontWeight: 700, color: 'var(--text-secondary, #475569)', borderBottom: '1px solid var(--border-light, #e2e8f0)', boxShadow: 'inset 0 -1px 0 var(--border-light, #e2e8f0)', width: colWidths.location, whiteSpace: 'nowrap' }}>
                        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span>City & Address</span>
                          <ColumnResizer colKey="location" isResizing={resizingCol === 'location'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                        </div>
                      </th>
                      <th style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-secondary, #f8fafc)', padding: '0.75rem 0.85rem', fontWeight: 700, color: 'var(--text-secondary, #475569)', borderBottom: '1px solid var(--border-light, #e2e8f0)', boxShadow: 'inset 0 -1px 0 var(--border-light, #e2e8f0)', width: colWidths.incharge, whiteSpace: 'nowrap' }}>
                        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span>Incharge & Contact</span>
                          <ColumnResizer colKey="incharge" isResizing={resizingCol === 'incharge'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                        </div>
                      </th>
                      <th style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-secondary, #f8fafc)', padding: '0.75rem 0.85rem', fontWeight: 700, color: 'var(--text-secondary, #475569)', borderBottom: '1px solid var(--border-light, #e2e8f0)', boxShadow: 'inset 0 -1px 0 var(--border-light, #e2e8f0)', width: colWidths.gstin, whiteSpace: 'nowrap' }}>
                        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span>GSTIN</span>
                          <ColumnResizer colKey="gstin" isResizing={resizingCol === 'gstin'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                        </div>
                      </th>
                      <th style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-secondary, #f8fafc)', padding: '0.75rem 0.85rem', textAlign: 'right', fontWeight: 700, color: 'var(--text-secondary, #475569)', borderBottom: '1px solid var(--border-light, #e2e8f0)', boxShadow: 'inset 0 -1px 0 var(--border-light, #e2e8f0)', width: colWidths.actions, whiteSpace: 'nowrap' }}>
                        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
                          <span>Actions</span>
                          <ColumnResizer colKey="actions" isResizing={resizingCol === 'actions'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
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
                          style={{ borderBottom: '1px solid var(--border-light, #e2e8f0)', transition: 'background-color 0.15s' }}
                          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-hover, #f8fafc)'}
                          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                        >
                          <td style={{ padding: '0.75rem 0.65rem', textAlign: 'center', color: '#64748b', fontWeight: 600 }}>
                            {startIndex + index + 1}
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <div style={{ padding: '5px', borderRadius: '6px', background: '#eff6ff', color: 'var(--accent-color)' }}>
                                <IconComp size={15} />
                              </div>
                              <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                                {br.branch_name}
                              </span>
                            </div>
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem' }}>
                            <span style={{ fontSize: '0.74rem', background: '#f1f5f9', color: '#334155', padding: '2px 7px', borderRadius: '4px', fontWeight: 700, fontFamily: 'monospace', border: '1px solid #cbd5e1', display: 'inline-flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap' }}>
                              <Lock size={10} color="#64748b" />
                              {br.branch_code || br.id}
                            </span>
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem' }}>
                            {(br.custom_code || br.legacy_code) ? (
                              <span style={{ fontSize: '0.74rem', background: '#ecfdf5', color: '#047857', padding: '2px 7px', borderRadius: '4px', fontWeight: 700, fontFamily: 'monospace', border: '1px solid #a7f3d0' }}>
                                {br.custom_code || br.legacy_code}
                              </span>
                            ) : (
                              <span style={{ color: '#94a3b8' }}>-</span>
                            )}
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem' }}>
                            <span style={{ padding: '2px 8px', borderRadius: '12px', fontSize: '0.72rem', fontWeight: 700, background: br.location_type === 'Headquarters' ? '#dbeafe' : '#f1f5f9', color: br.location_type === 'Headquarters' ? '#1e40af' : '#475569' }}>
                              {br.location_type}
                            </span>
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem', color: 'var(--text-secondary)' }}>
                            {br.city ? (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                <MapPin size={12} color="#64748b" />
                                <span>{br.city}{br.state ? `, ${br.state}` : ''}</span>
                              </div>
                            ) : (
                              <span style={{ color: '#94a3b8' }}>-</span>
                            )}
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem', color: 'var(--text-secondary)' }}>
                            {br.incharge_name ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{br.incharge_name}</span>
                                {br.phone && <span style={{ fontSize: '0.72rem' }}>{br.phone}</span>}
                              </div>
                            ) : br.phone ? (
                              <span>{br.phone}</span>
                            ) : (
                              <span style={{ color: '#94a3b8' }}>-</span>
                            )}
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem', color: 'var(--text-secondary)', fontFamily: br.gstin ? 'monospace' : 'inherit' }}>
                            {br.gstin || <span style={{ color: '#94a3b8' }}>-</span>}
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem', textAlign: 'right' }}>
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.4rem' }}>
                              <button
                                type="button"
                                onClick={() => handleOpenEditBranch(br)}
                                title="Edit Branch"
                                style={{ padding: '0.3rem 0.55rem', borderRadius: '5px', border: '1px solid var(--border-light)', background: 'none', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                              >
                                <Edit3 size={12} /> Edit
                              </button>
                              {br.location_type !== 'Headquarters' && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteBranch(br.id, br.branch_name)}
                                  title="Remove Branch"
                                  style={{ padding: '0.3rem 0.55rem', borderRadius: '5px', border: '1px solid #fecaca', background: '#fef2f2', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 600, color: '#b91c1c', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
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

              <StandardTablePagination
                currentPage={currentPage}
                totalRecords={totalRecords}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={(newSize) => {
                  setPageSize(newSize);
                  setCurrentPage(1);
                }}
                style={{ marginTop: '0.85rem' }}
              />
            </div>
          ) : (
            <div>
              <div className={tileStyles.customGrid} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '1rem' }}>
                {paginatedBranches.map((br) => {
                  const IconComp = LOCATION_TYPES.find(t => t.id === br.location_type)?.icon || Building;
                  return (
                    <div
                      key={br.id || br.branch_code}
                      className={tileStyles.customCard}
                      style={{
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-light)',
                        borderRadius: '10px',
                        padding: '1.25rem',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        boxShadow: '0 2px 4px rgba(0,0,0,0.03)',
                        transition: 'border-color 0.15s ease'
                      }}
                    >
                      <div>
                        {/* Top Header */}
                        <div className={tileStyles.customWrap} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.65rem' }}>
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <IconComp size={16} color="var(--accent-color)" />
                              <h4 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                                {br.branch_name}
                              </h4>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.35rem', flexWrap: 'wrap' }}>
                              <span
                                style={{
                                  fontSize: '0.72rem',
                                  background: '#f1f5f9',
                                  color: '#334155',
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                  fontWeight: 700,
                                  fontFamily: 'monospace',
                                  border: '1px solid #cbd5e1',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '3px'
                                }}
                                title="SaaS System Branch UID (Protected)"
                              >
                                <Lock size={10} color="#64748b" />
                                {br.branch_code || br.id}
                              </span>
                              {(br.custom_code || br.legacy_code) && (
                                <span
                                  style={{
                                    fontSize: '0.72rem',
                                    background: '#ecfdf5',
                                    color: '#047857',
                                    padding: '1px 6px',
                                    borderRadius: '4px',
                                    fontWeight: 700,
                                    fontFamily: 'monospace',
                                    border: '1px solid #a7f3d0'
                                  }}
                                  title="Tenant Custom Branch Code"
                                >
                                  Code: {br.custom_code || br.legacy_code}
                                </span>
                              )}
                            </div>
                          </div>

                          <span style={{
                            padding: '2px 8px',
                            borderRadius: '12px',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            background: br.location_type === 'Headquarters' ? '#dbeafe' : '#f1f5f9',
                            color: br.location_type === 'Headquarters' ? '#1e40af' : '#475569'
                          }}>
                            {br.location_type}
                          </span>
                        </div>

                        {/* Details */}
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '0.4rem', margin: '0.65rem 0' }}>
                          {br.address && (
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
                              <MapPin size={13} style={{ flexShrink: 0, marginTop: '2px' }} />
                              <span>{br.address}{br.city ? `, ${br.city}` : ''}{br.state ? `, ${br.state}` : ''}{br.pincode ? ` - ${br.pincode}` : ''}</span>
                            </div>
                          )}

                          {br.gstin && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <FileText size={13} />
                              <span>GSTIN: <strong>{br.gstin}</strong></span>
                            </div>
                          )}

                          {br.incharge_name && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <User size={13} />
                              <span>Incharge: <strong>{br.incharge_name}</strong></span>
                            </div>
                          )}

                          {br.phone && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <Phone size={13} />
                              <span>{br.phone}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Bottom Actions */}
                      <div className={tileStyles.customActions} style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', borderTop: '1px solid var(--border-light)', paddingTop: '0.75rem', marginTop: '0.5rem' }}>
                        <button
                          type="button"
                          onClick={() => handleOpenEditBranch(br)}
                          style={{
                            padding: '0.35rem 0.65rem',
                            borderRadius: '5px',
                            border: '1px solid var(--border-light)',
                            background: 'none',
                            cursor: 'pointer',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            color: 'var(--text-primary)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}
                        >
                          <Edit3 size={12} /> Edit
                        </button>

                        {br.location_type !== 'Headquarters' && (
                          <button
                            type="button"
                            onClick={() => handleDeleteBranch(br.id, br.branch_name)}
                            style={{
                              padding: '0.35rem 0.65rem',
                              borderRadius: '5px',
                              border: '1px solid #fecaca',
                              background: '#fef2f2',
                              cursor: 'pointer',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              color: '#b91c1c',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}
                          >
                            <Trash2 size={12} /> Remove
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <StandardTablePagination
                currentPage={currentPage}
                totalRecords={totalRecords}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={(newSize) => {
                  setPageSize(newSize);
                  setCurrentPage(1);
                }}
                style={{ marginTop: '1.25rem' }}
              />
            </div>
          )}
        </div>
      )}

      {/* MODAL: ADD / EDIT BRANCH */}
      {showBranchModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.6)',
          backdropFilter: 'blur(3px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 100000,
          padding: '1rem'
        }}>
          <div className="card" style={{ padding: '1.75rem', width: '100%', maxWidth: '580px', maxHeight: '90vh', overflowY: 'auto', background: '#fff', borderRadius: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-light)', paddingBottom: '0.75rem', marginBottom: '1.25rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <MapPin size={20} color="var(--accent-color)" />
                {editingBranch ? 'Edit Branch Location' : 'Add New Branch / Plant Location'}
              </h3>
              <button
                type="button"
                onClick={() => setShowBranchModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6b7280' }}
              >
                <X size={18} />
              </button>
            </div>

            {branchModalError && (
              <div style={{ padding: '0.65rem 0.85rem', background: '#fee2e2', border: '1px solid #fca5a5', borderRadius: '6px', color: '#991b1b', fontSize: '0.8rem', marginBottom: '1rem' }}>
                {branchModalError}
              </div>
            )}

            {/* Top SaaS Level Managed Identifiers Banner (Locked / Read-Only) */}
            <div style={{
              background: 'linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%)',
              border: '1px solid #cbd5e1',
              borderRadius: '8px',
              padding: '0.85rem 1rem',
              marginBottom: '1rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.5rem'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <ShieldCheck size={16} color="#4f46e5" />
                  <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#1e293b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                    SaaS Level Managed Identifiers
                  </span>
                </div>
                <span style={{
                  fontSize: '0.68rem',
                  background: '#ecfdf5',
                  color: '#065f46',
                  border: '1px solid #a7f3d0',
                  padding: '2px 8px',
                  borderRadius: '12px',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px'
                }}>
                  <Lock size={10} /> 🔒 Locked / System Managed
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '0.65rem', marginTop: '0.2rem' }}>
                <div style={{ background: '#fff', padding: '0.45rem 0.65rem', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                  <span style={{ fontSize: '0.66rem', color: '#64748b', display: 'block', fontWeight: 600 }}>Tenant Code</span>
                  <span style={{ fontSize: '0.85rem', fontFamily: 'monospace', fontWeight: 800, color: '#0f172a' }}>
                    {editingBranch?.tenant_code || (branches[0]?.tenant_code || 'TNT00002')}
                  </span>
                </div>

                <div style={{ background: '#fff', padding: '0.45rem 0.65rem', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                  <span style={{ fontSize: '0.66rem', color: '#64748b', display: 'block', fontWeight: 600 }}>System Branch UID</span>
                  <span style={{ fontSize: '0.85rem', fontFamily: 'monospace', fontWeight: 800, color: '#4338ca' }}>
                    {editingBranch?.branch_code || editingBranch?.id || '(Auto-assigned on save)'}
                  </span>
                </div>

                <div style={{ background: '#fff', padding: '0.45rem 0.65rem', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                  <span style={{ fontSize: '0.66rem', color: '#64748b', display: 'block', fontWeight: 600 }}>Tenant Company</span>
                  <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#334155', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block' }}>
                    {effectiveCompany}
                  </span>
                </div>
              </div>
            </div>

            <form onSubmit={handleSaveBranch} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '0.75rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '0.35rem' }}>
                    Branch / Location Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={branchFormData.branchName}
                    onChange={(e) => setBranchFormData({ ...branchFormData, branchName: e.target.value })}
                    placeholder="e.g. Mumbai Regional Office"
                    style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '0.35rem' }} title="Tenant internal custom branch code (e.g. NSMLR, NSTLP, HQ-01)">
                    Branch Code <span style={{ fontWeight: 400, color: '#64748b', fontSize: '0.72rem' }}>(Custom / Alias)</span>
                  </label>
                  <input
                    type="text"
                    value={branchFormData.customCode}
                    onChange={(e) => setBranchFormData({ ...branchFormData, customCode: e.target.value.toUpperCase() })}
                    placeholder="e.g. NSMLR, HQ-01"
                    style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem', textTransform: 'uppercase', fontWeight: 600 }}
                  />
                  <span style={{ fontSize: '0.68rem', color: '#64748b', display: 'block', marginTop: '2px' }}>
                    Tenant apne anusar code set kar sakta hai
                  </span>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '0.35rem' }}>
                  Location Type
                </label>
                <select
                  value={branchFormData.locationType}
                  onChange={(e) => setBranchFormData({ ...branchFormData, locationType: e.target.value })}
                  style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                >
                  {LOCATION_TYPES.map(t => (
                    <option key={t.id} value={t.id}>{t.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '0.35rem' }}>
                  Street Address
                </label>
                <textarea
                  rows={2}
                  value={branchFormData.address}
                  onChange={(e) => setBranchFormData({ ...branchFormData, address: e.target.value })}
                  placeholder="Plot/Office #, Industrial Area, Landmark"
                  style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem', resize: 'vertical' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '0.35rem' }}>
                    City
                  </label>
                  <input
                    type="text"
                    value={branchFormData.city}
                    onChange={(e) => setBranchFormData({ ...branchFormData, city: e.target.value })}
                    placeholder="Mumbai"
                    style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '0.35rem' }}>
                    State
                  </label>
                  <input
                    type="text"
                    value={branchFormData.state}
                    onChange={(e) => setBranchFormData({ ...branchFormData, state: e.target.value })}
                    placeholder="Maharashtra"
                    style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '0.35rem' }}>
                    PIN Code
                  </label>
                  <input
                    type="text"
                    value={branchFormData.pincode}
                    onChange={(e) => setBranchFormData({ ...branchFormData, pincode: e.target.value })}
                    placeholder="400001"
                    style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '0.75rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '0.35rem' }}>
                    Branch Specific GSTIN (Optional)
                  </label>
                  <input
                    type="text"
                    value={branchFormData.gstin}
                    onChange={(e) => setBranchFormData({ ...branchFormData, gstin: e.target.value })}
                    placeholder="27AABCU9603R1ZM"
                    style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem', textTransform: 'uppercase' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '0.35rem' }}>
                    Branch Incharge / Manager
                  </label>
                  <input
                    type="text"
                    value={branchFormData.inchargeName}
                    onChange={(e) => setBranchFormData({ ...branchFormData, inchargeName: e.target.value })}
                    placeholder="e.g. Ramesh Patil"
                    style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '0.35rem' }}>
                    Phone / Mobile
                  </label>
                  <input
                    type="text"
                    value={branchFormData.phone}
                    onChange={(e) => setBranchFormData({ ...branchFormData, phone: e.target.value })}
                    placeholder="+91 98200XXXXX"
                    style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '0.35rem' }}>
                    Branch Email
                  </label>
                  <input
                    type="email"
                    value={branchFormData.email}
                    onChange={(e) => setBranchFormData({ ...branchFormData, email: e.target.value })}
                    placeholder="mumbai@example.com"
                    style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                  />
                </div>
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', borderTop: '1px solid var(--border-light)', paddingTop: '1rem', marginTop: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => setShowBranchModal(false)}
                  style={{ padding: '0.5rem 1rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: 'none', cursor: 'pointer', fontSize: '0.82rem' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingBranch}
                  style={{
                    padding: '0.55rem 1.35rem',
                    borderRadius: '6px',
                    border: 'none',
                    background: 'var(--accent-color)',
                    color: '#fff',
                    fontWeight: 700,
                    fontSize: '0.85rem',
                    cursor: savingBranch ? 'not-allowed' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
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
