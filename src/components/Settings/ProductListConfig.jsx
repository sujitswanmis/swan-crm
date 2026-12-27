'use client';

import { SettingsGrid } from './Integrations/IntegrationTable';
import { useTableColumnResize, ColumnResizer } from '@/utils/tableColumnResize';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Package, Plus, Search, Filter, Download, Upload, Edit3, Trash2,
  CheckCircle2, AlertCircle, X, RefreshCw, Building2, Layers,
  IndianRupee, Tag, BarChart3, ArrowUpDown, Check, FileSpreadsheet,
  Info, FileUp, FileText, Loader2, ChevronDown, Eye, CheckCircle, FileCheck,
  ShieldCheck
} from 'lucide-react';
import Papa from 'papaparse';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import {
  getTenantProducts,
  saveTenantProduct,
  deleteTenantProduct,
  deleteTenantProductsBulk,
  toggleTenantProductStatus,
  importTenantProducts
} from '@/app/actions/tenantProducts';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { expandCompanyAliases, formatBranchStandard, formatBranchTooltip } from '@/utils/branchAccess';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';

const isUniversalBranchValue = (branchName, branchId) => {
  const cleanName = String(branchName || '').trim().toLowerCase();
  const cleanId = String(branchId || '').trim().toUpperCase();
  return (!cleanName && !cleanId) || cleanName === 'all branches' || cleanName === 'all' || cleanId === 'ALL';
};

const buildTokenSet = (values = []) => {
  const tokens = new Set();
  for (const val of values) {
    const clean = String(val || '').trim();
    if (!clean) continue;
    tokens.add(clean.toLowerCase());
    for (const alias of expandCompanyAliases(clean)) {
      if (alias) tokens.add(String(alias).trim().toLowerCase());
    }
  }
  return tokens;
};

const resolveBranchRecord = (rawBranchName, rawBranchId, branches = []) => {
  if (isUniversalBranchValue(rawBranchName, rawBranchId)) return null;
  const probeTokens = buildTokenSet([rawBranchName, rawBranchId]);
  if (probeTokens.size === 0) return null;

  return branches.find(b => {
    const branchTokens = buildTokenSet([b.id, b.branch_code, b.custom_code, b.legacy_code, b.branch_name]);
    for (const t of probeTokens) {
      if (branchTokens.has(t)) return true;
    }
    return false;
  }) || null;
};

const getDisplayBranchName = (product, branches = []) => {
  if (isUniversalBranchValue(product?.branch_name, product?.branch_id)) return 'All Branches';
  const matched = resolveBranchRecord(product?.branch_name, product?.branch_id, branches);
  return matched?.branch_name || product?.branch_name || 'All Branches';
};

const productMatchesBranchSelection = (product, selectedBranch, branches = []) => {
  if (!selectedBranch || selectedBranch === 'ALL') return true;
  if (isUniversalBranchValue(product?.branch_name, product?.branch_id)) return true;

  const matchedSelected = resolveBranchRecord(selectedBranch, null, branches);
  const targetTokens = matchedSelected
    ? buildTokenSet([
        selectedBranch,
        matchedSelected.id,
        matchedSelected.branch_code,
        matchedSelected.custom_code,
        matchedSelected.legacy_code,
        matchedSelected.branch_name
      ])
    : buildTokenSet([selectedBranch]);

  const productTokens = buildTokenSet([product?.branch_name, product?.branch_id]);
  for (const pt of productTokens) {
    if (targetTokens.has(pt)) return true;
  }
  return false;
};

const DEFAULT_CATEGORIES = [
  'SaaS Module',
  'SaaS Setup',
  'Software Service',
  'Subscription',
  'Consulting',
  'Implement',
  'Rotavator',
  'Plough',
  'Land Leveller',
  'Disc Harrow',
  'Cultivator',
  'Seeder',
  'Planter',
  'Harvesting',
  'Mulcher',
  'Spare Part',
  'Raw Material',
  'Machinery',
  'Finished Goods',
  'General'
];

const UOM_OPTIONS = [
  'Units', 'Pcs', 'Nos', 'Pair', 'Dozen', 'Set',
  'Box', 'Carton', 'Pack', 'Packet', 'Bag', 'Bottle', 'Can', 'Roll', 'Bundle', 'Sheet', 'Strip',
  'Kg', 'Gram', 'Quintal', 'Ton', 'Ltr', 'Ml', 'Mtr', 'Cm', 'Feet', 'Sq.Ft', 'Sq.Mtr',
  'Users/Mo', 'Users/Year', 'Month', 'Quarter', 'Year', 'Day', 'Hours',
  'License', 'Seat', 'Service', 'Project', 'Visit', 'Job', 'Trip', 'Call/Min', 'Credits'
];
const TAX_SLABS = [0, 5, 12, 18, 28];

const COVERAGE_TYPE_OPTIONS = ['Warranty', 'Guarantee', 'Both', 'None'];
const COVERAGE_UNIT_OPTIONS = ['Days', 'Months', 'Years'];

const COVERAGE_PERIOD_PRESETS_BY_UNIT = {
  Days: [
    { label: '7D', value: 7 },
    { label: '10D', value: 10 },
    { label: '15D', value: 15 },
    { label: '30D', value: 30 },
    { label: '45D', value: 45 },
    { label: '90D', value: 90 },
    { label: '100D', value: 100 },
    { label: '180D', value: 180 },
    { label: '365D', value: 365 }
  ],
  Months: [
    { label: '1M', value: 1 },
    { label: '2M', value: 2 },
    { label: '3M', value: 3 },
    { label: '6M', value: 6 },
    { label: '9M', value: 9 },
    { label: '12M', value: 12 },
    { label: '24M', value: 24 },
    { label: '36M', value: 36 },
    { label: '48M', value: 48 },
    { label: '60M', value: 60 },
    { label: '120M', value: 120 }
  ],
  Years: [
    { label: '1Y', value: 1 },
    { label: '2Y', value: 2 },
    { label: '3Y', value: 3 },
    { label: '5Y', value: 5 },
    { label: '10Y', value: 10 }
  ]
};

const formatCoveragePeriodDisplay = (period, unit = 'Months') => {
  if (period === undefined || period === null || period === '' || isNaN(Number(period))) return '-';
  const num = Number(period);
  const cleanUnit = (unit || 'Months').toLowerCase();
  if (cleanUnit.startsWith('day')) {
    return `${num} ${num === 1 ? 'Day' : 'Days'}`;
  }
  if (cleanUnit.startsWith('year')) {
    return `${num} ${num === 1 ? 'Year' : 'Years'}`;
  }
  return `${num}M (${num} ${num === 1 ? 'Month' : 'Months'})`;
};

const INITIAL_COL_WIDTHS = {
  select: 45,
  status: 90,
  name: 240,
  sku: 140,
  branch: 170,
  category: 140,
  subcategory: 130,
  coverage_type: 125,
  coverage_period: 125,
  coverage_terms: 175,
  price: 130,
  tax: 90,
  hsn: 110,
  stock: 100,
  uom: 90,
  updated: 140,
  actions: 110
};

export default function ProductListConfig({ userCompany = '' }) {
  const effectiveCompany = userCompany || 'Swan Hosting';
  const storageKey = `crm_products_col_widths_${effectiveCompany.replace(/\s+/g, '_').toLowerCase()}`;

  // Data state
  const [products, setProducts] = useState([]);
  const [branches, setBranches] = useState([]);
  const customUomStorageKey = `crm_custom_uoms_${effectiveCompany.replace(/\s+/g, '_').toLowerCase()}`;
  const [customUoms, setCustomUoms] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = JSON.parse(localStorage.getItem(`crm_custom_uoms_${(userCompany || 'Swan Hosting').replace(/\s+/g, '_').toLowerCase()}`) || '[]');
        return Array.isArray(saved) ? saved : [];
      } catch {
        return [];
      }
    }
    return [];
  });
  const [showAddUom, setShowAddUom] = useState(false);
  const [newUomInput, setNewUomInput] = useState('');

  const availableUomOptions = useMemo(() => {
    const merged = [...UOM_OPTIONS, ...customUoms];
    for (const p of products || []) {
      const u = String(p?.uom || '').trim();
      if (u) merged.push(u);
    }
    const seen = new Set();
    const out = [];
    for (const u of merged) {
      const clean = String(u || '').trim();
      if (!clean) continue;
      const lower = clean.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      out.push(clean);
    }
    return out;
  }, [customUoms, products]);

  const handleAddCustomUom = () => {
    const clean = String(newUomInput || '').trim().slice(0, 32);
    if (!clean) return;
    const exists = availableUomOptions.find((u) => u.toLowerCase() === clean.toLowerCase());
    if (exists) {
      setFormData(prev => ({ ...prev, uom: exists }));
      setNewUomInput('');
      setShowAddUom(false);
      return;
    }
    const next = [...customUoms, clean];
    setCustomUoms(next);
    try {
      localStorage.setItem(customUomStorageKey, JSON.stringify(next));
    } catch {}
    setFormData(prev => ({ ...prev, uom: clean }));
    setNewUomInput('');
    setShowAddUom(false);
  };
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBranch, setSelectedBranch] = useState('ALL');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL'); // ALL | ACTIVE | INACTIVE

  // Page Navigation State (synced with Config Master)
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const s = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (s.defaultPageSize) {
          return s.defaultPageSize === 'All' ? 100000 : (Number(s.defaultPageSize) || 25);
        }
      } catch (e) {}
    }
    return 25;
  });

  // Live Sync with Config Master Page Navigation Rules
  useEffect(() => {
    const syncNavSettings = () => {
      try {
        const s = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (s.defaultPageSize) {
          const defSize = s.defaultPageSize === 'All' ? 100000 : (Number(s.defaultPageSize) || 25);
          setPageSize(defSize);
        }
      } catch (e) {}
    };
    window.addEventListener('crm_page_nav_updated', syncNavSettings);
    window.addEventListener('crm_config_updated', syncNavSettings);
    return () => {
      window.removeEventListener('crm_page_nav_updated', syncNavSettings);
      window.removeEventListener('crm_config_updated', syncNavSettings);
    };
  }, []);

  // Automatic Page Reset when search or filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedBranch, selectedCategory, statusFilter]);

  // Modals
  const [showAddEditModal, setShowAddEditModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [savingProduct, setSavingProduct] = useState(false);
  const [formError, setFormError] = useState(null);

  const [showImportModal, setShowImportModal] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importMode, setImportMode] = useState('file'); // 'file' | 'text'
  const [importFile, setImportFile] = useState(null);
  const [parsedItems, setParsedItems] = useState([]);
  const [isDragging, setIsDragging] = useState(false);
  const [importText, setImportText] = useState('');
  const [importBranch, setImportBranch] = useState('All Branches');
  const [importCategory, setImportCategory] = useState('General');
  const [importResult, setImportResult] = useState(null);
  const [previewSearch, setPreviewSearch] = useState('');
  const [previewFilter, setPreviewFilter] = useState('ALL'); // 'ALL' | 'VALID' | 'ISSUES'
  const [showExportDropdown, setShowExportDropdown] = useState(false);
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const fileInputRef = useRef(null);
  const exportDropdownRef = useRef(null);

  // Delete confirm
  const [deletingProductId, setDeletingProductId] = useState(null);
  const [selectedProductIds, setSelectedProductIds] = useState([]);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false);

  // Column Resizing state
  const { colWidths, resizingCol, handleResizeStart, resetColWidth, getTotalTableWidth } =
    useTableColumnResize(storageKey, INITIAL_COL_WIDTHS, { select: 45 });

  // Form State
  const [formData, setFormData] = useState({
    name: '',
    sku: '',
    category: 'Implement',
    subCategory: '',
    coverageType: 'Warranty',
    coveragePeriod: 12,
    coveragePeriodUnit: 'Months',
    coverageTerms: 'Manufacturing Defects Only',
    branchName: 'All Branches',
    uom: 'Units',
    price: '',
    taxRate: 18,
    hsnCode: '8432',
    stockQuantity: '',
    minOrderQty: 1,
    description: '',
    isActive: true
  });

  // Show Toast
  const showToast = useCallback((msg, type = 'success') => {
    setToastMessage({ text: msg, type });
    setTimeout(() => setToastMessage(null), 3500);
  }, []);

  // Fetch branches and products
  const loadInitialData = useCallback(async () => {
    setLoading(true);
    try {
      const [brRes, prRes] = await Promise.all([
        getTenantBranches(effectiveCompany),
        getTenantProducts(effectiveCompany, 'ALL')
      ]);

      if (brRes?.success && Array.isArray(brRes.branches)) {
        setBranches(brRes.branches);
      }
      if (prRes?.success && Array.isArray(prRes.products)) {
        setProducts(prRes.products);
      }
    } catch (err) {
      console.error('Error loading product data:', err);
      showToast('Failed to load products', 'error');
    } finally {
      setLoading(false);
    }
  }, [effectiveCompany, showToast]);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (exportDropdownRef.current && !exportDropdownRef.current.contains(e.target)) {
        setShowExportDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const prRes = await getTenantProducts(effectiveCompany, 'ALL');
      if (prRes?.success && Array.isArray(prRes.products)) {
        setProducts(prRes.products);
        showToast('Products refreshed successfully!');
      }
    } catch (_) {
      showToast('Refresh failed', 'error');
    } finally {
      setRefreshing(false);
    }
  };

  // --- Modal Openers ---
  const handleOpenAddModal = () => {
    setEditingProduct(null);
    setFormError(null);
    setFormData({
      name: '',
      sku: '',
      category: 'Implement',
      subCategory: '',
      coverageType: 'Warranty',
      coveragePeriod: 12,
      coveragePeriodUnit: 'Months',
      coverageTerms: 'Manufacturing Defects Only',
      branchName: selectedBranch !== 'ALL' ? selectedBranch : 'All Branches',
      uom: 'Units',
      price: '',
      taxRate: 18,
      hsnCode: '8432',
      stockQuantity: '',
      minOrderQty: 1,
      description: '',
      isActive: true
    });
    setShowAddEditModal(true);
  };

  const handleOpenEditModal = (p) => {
    setEditingProduct(p);
    setFormError(null);
    const resolvedBranch = resolveBranchRecord(p.branch_name, p.branch_id, branches);
    const initialBranchName = isUniversalBranchValue(p.branch_name, p.branch_id)
      ? 'All Branches'
      : (resolvedBranch?.branch_name || p.branch_name || 'All Branches');
    setFormData({
      name: p.name || '',
      sku: p.sku || '',
      category: p.category || 'General',
      subCategory: p.sub_category || '',
      coverageType: p.coverage_type || 'Warranty',
      coveragePeriod: p.coverage_period !== undefined && p.coverage_period !== null && p.coverage_period !== '' ? p.coverage_period : '',
      coveragePeriodUnit: p.coverage_period_unit || 'Months',
      coverageTerms: p.coverage_terms !== undefined && p.coverage_terms !== null ? p.coverage_terms : 'Manufacturing Defects Only',
      branchName: initialBranchName,
      uom: p.uom || 'Units',
      price: p.price ?? '',
      taxRate: p.tax_rate ?? 18,
      hsnCode: p.hsn_code || '',
      stockQuantity: p.stock_quantity ?? '',
      minOrderQty: p.min_order_qty ?? 1,
      description: p.description || '',
      isActive: p.is_active !== false
    });
    setShowAddEditModal(true);
  };

  // --- Save Product Handler ---
  const handleSaveProduct = async (e) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      setFormError('Product Name is required.');
      return;
    }

    setSavingProduct(true);
    setFormError(null);

    try {
      const matchedBranch = resolveBranchRecord(formData.branchName, null, branches);
      const resolvedTenantId = matchedBranch?.tenant_id || branches[0]?.tenant_id || null;
      const payload = {
        id: editingProduct ? editingProduct.id : null,
        company: effectiveCompany,
        tenantId: resolvedTenantId,
        branchId: matchedBranch ? (matchedBranch.id || matchedBranch.branch_code) : 'ALL',
        branchName: matchedBranch ? matchedBranch.branch_name : (formData.branchName || 'All Branches'),
        name: formData.name.trim(),
        sku: formData.sku.trim(),
        category: formData.category,
        subCategory: formData.subCategory,
        coverageType: formData.coverageType,
        coveragePeriod: formData.coveragePeriod !== '' && !isNaN(Number(formData.coveragePeriod)) ? Number(formData.coveragePeriod) : null,
        coveragePeriodUnit: formData.coveragePeriodUnit || 'Months',
        coverageTerms: formData.coverageTerms,
        uom: formData.uom,
        price: formData.price !== '' ? Number(formData.price) : 0,
        taxRate: Number(formData.taxRate) || 0,
        hsnCode: formData.hsnCode,
        stockQuantity: formData.stockQuantity !== '' ? Number(formData.stockQuantity) : 0,
        minOrderQty: Number(formData.minOrderQty) || 1,
        description: formData.description,
        isActive: formData.isActive
      };

      const res = await saveTenantProduct(payload);
      if (res.success && res.product) {
        showToast(res.message || 'Product saved successfully!');
        setShowAddEditModal(false);
        // Refresh local state immediately
        setProducts(prev => {
          const idx = prev.findIndex(item => item.id === res.product.id || (item.sku && item.sku === res.product.sku));
          if (idx >= 0) {
            const updated = [...prev];
            updated[idx] = res.product;
            return updated;
          }
          return [res.product, ...prev];
        });
      } else {
        setFormError(res.error || 'Failed to save product.');
      }
    } catch (err) {
      console.error('Save product error:', err);
      setFormError(err.message || 'An unexpected error occurred.');
    } finally {
      setSavingProduct(false);
    }
  };

  // --- Toggle Active Status ---
  const handleToggleStatus = async (p) => {
    const nextStatus = !p.is_active;
    // Optimistic UI update
    setProducts(prev => prev.map(item => item.id === p.id ? { ...item, is_active: nextStatus } : item));
    try {
      const res = await toggleTenantProductStatus(p.id, effectiveCompany, nextStatus);
      if (!res.success) {
        // Rollback
        setProducts(prev => prev.map(item => item.id === p.id ? { ...item, is_active: p.is_active } : item));
        showToast('Failed to update status', 'error');
      } else {
        showToast(`Product set to ${nextStatus ? 'Active' : 'Inactive'}`);
      }
    } catch (_) {
      setProducts(prev => prev.map(item => item.id === p.id ? { ...item, is_active: p.is_active } : item));
      showToast('Error updating status', 'error');
    }
  };

  // --- Delete Product Handler ---
  const handleDeleteProduct = async (id) => {
    try {
      const res = await deleteTenantProduct(id, effectiveCompany);
      if (res.success) {
        setProducts(prev => prev.filter(p => p.id !== id));
        setSelectedProductIds(prev => prev.filter(item => item !== id));
        showToast('Product deleted successfully');
      } else {
        showToast(res.error || 'Failed to delete product', 'error');
      }
    } catch (err) {
      showToast(err.message || 'Error deleting product', 'error');
    } finally {
      setDeletingProductId(null);
    }
  };

  // --- Bulk Selection Handlers ---
  const handleToggleSelectProduct = (id) => {
    setSelectedProductIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAll = () => {
    const targetList = paginatedProducts.length > 0 ? paginatedProducts : filteredProducts;
    const allSelected = targetList.length > 0 && targetList.every(p => selectedProductIds.includes(p.id));
    if (allSelected) {
      setSelectedProductIds(prev => prev.filter(id => !targetList.some(p => p.id === id)));
    } else {
      setSelectedProductIds(prev => Array.from(new Set([...prev, ...targetList.map(p => p.id)])));
    }
  };

  const handleConfirmBulkDelete = async () => {
    if (selectedProductIds.length === 0) return;
    setBulkDeleting(true);
    try {
      const res = await deleteTenantProductsBulk(selectedProductIds, effectiveCompany);
      if (res.success) {
        showToast(`Successfully deleted ${res.count} products!`);
        setProducts(prev => prev.filter(p => !selectedProductIds.includes(p.id)));
        setSelectedProductIds([]);
        setShowBulkDeleteConfirm(false);
      } else {
        showToast(res.error || 'Failed to delete selected products.', 'error');
      }
    } catch (err) {
      showToast(err.message || 'Error deleting products.', 'error');
    } finally {
      setBulkDeleting(false);
    }
  };

  // --- Export to CSV ---
  const handleExportCSV = () => {
    if (filteredProducts.length === 0) {
      showToast('No products to export', 'error');
      return;
    }

    const headers = [
      'Name', 'SKU', 'Branch', 'Category', 'Sub-Category', 'Coverage Type', 'Coverage Period', 'Coverage Duration', 'Coverage Terms', 'UOM', 'Price', 'Tax Rate %', 'HSN Code', 'Stock Qty', 'Min Order Qty', 'Status', 'Description'
    ];

    const rows = filteredProducts.map(p => [
      `"${(p.name || '').replace(/"/g, '""')}"`,
      `"${(p.sku || '').replace(/"/g, '""')}"`,
      `"${(p.branch_name || 'All Branches').replace(/"/g, '""')}"`,
      `"${(p.category || '').replace(/"/g, '""')}"`,
      `"${(p.sub_category || '').replace(/"/g, '""')}"`,
      `"${(p.coverage_type || 'None').replace(/"/g, '""')}"`,
      p.coverage_period !== undefined && p.coverage_period !== null ? p.coverage_period : '',
      `"${(p.coverage_period_unit || 'Months').replace(/"/g, '""')}"`,
      `"${(p.coverage_terms || '').replace(/"/g, '""')}"`,
      `"${(p.uom || 'Units').replace(/"/g, '""')}"`,
      p.price || 0,
      p.tax_rate || 0,
      `"${(p.hsn_code || '').replace(/"/g, '""')}"`,
      p.stock_quantity || 0,
      p.min_order_qty || 1,
      p.is_active !== false ? 'Active' : 'Inactive',
      `"${(p.description || '').replace(/"/g, '""')}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    const dateStr = new Date().toISOString().slice(0, 10);
    link.setAttribute('download', `Products_${effectiveCompany.replace(/\s+/g, '_')}_${dateStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast(`Exported ${filteredProducts.length} products to CSV!`);
  };

  // --- Download Sample CSV Template ---
  const handleDownloadSampleCsv = () => {
    const headers = [
      'Name',
      'SKU',
      'Branch',
      'Category',
      'Sub-Category',
      'Coverage Type',
      'Coverage Period',
      'Coverage Duration',
      'Coverage Terms',
      'Price',
      'Tax Rate %',
      'HSN Code',
      'Stock Qty',
      'Min Order Qty',
      'UOM',
      'Description'
    ];

    const sampleRows = [
      ['Rotavator – Super Series', 'SWAN-ROTA-01', 'All Branches', 'Implement', 'Rotary Tiller', 'Warranty', '12', 'Months', 'Manufacturing Defects Only', '115000', '18', '8432', '15', '1', 'Units', 'Heavy duty super series rotavator with multi speed gearbox'],
      ['Laser Land Leveller', 'SWAN-LLL-02', 'NSMLR', 'Land Leveller', 'Dual Slope', 'Warranty', '24', 'Months', 'Manufacturing Defects Only', '325000', '18', '8432', '8', '1', 'Units', 'Precision dual slope transmitter receiver system'],
      ['Genuine Blade 28T', 'SWAN-BLD-28', 'All Branches', 'Spare Part', 'Rotary Blades', 'Guarantee', '45', 'Days', 'Breakage & Manufacturing Defects', '650', '18', '843290', '200', '10', 'Pcs', 'High carbon boron steel rotary tiller blades'],
      ['Quick Replacement Wear Kit', 'SWAN-KIT-07', 'All Branches', 'Spare Part', 'Fast Replacement', 'Guarantee', '7', 'Days', 'Instant 7 Days Replacement Policy', '1450', '18', '843290', '80', '5', 'Box', '7 Days instant customer replacement spare kit'],
      ['Super Seeder 8 Row', 'SWAN-SEED-08', 'NSTL', 'Seeder', 'Direct Sowing', 'Both', '100', 'Days', 'Comprehensive 100 Days Warranty & Field Guarantee', '245000', '18', '8432', '5', '1', 'Units', 'Next generation super seeder for direct sowing'],
      ['Hydraulic Reversible MB Plough', 'SWAN-PLOW-03', 'All Branches', 'Plough', 'Mould Board', 'Warranty', '12', 'Months', 'Manufacturing Defects Only', '95000', '18', '8432', '12', '1', 'Units', 'Heavy duty reversible mould board plough']
    ];

    const csvContent = '\uFEFF' + [
      headers.join(','),
      ...sampleRows.map(row => row.map(cell => `"${(cell || '').replace(/"/g, '""')}"`).join(','))
    ].join('\r\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'Product_Import_Sample_Template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('Sample CSV template downloaded!');
  };

  // --- Download Sample Excel Template (.xlsx) ---
  const handleDownloadSampleExcel = async () => {
    try {
      const ExcelJS = (await import('exceljs')).default;
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'SPC Workplace';
      const sheet = workbook.addWorksheet('Products');

      sheet.columns = [
        { header: 'Name', key: 'name', width: 32 },
        { header: 'SKU', key: 'sku', width: 18 },
        { header: 'Branch', key: 'branch', width: 20 },
        { header: 'Category', key: 'category', width: 18 },
        { header: 'Sub-Category', key: 'sub_category', width: 18 },
        { header: 'Coverage Type', key: 'coverage_type', width: 18 },
        { header: 'Coverage Period', key: 'coverage_period', width: 18 },
        { header: 'Coverage Duration', key: 'coverage_period_unit', width: 18 },
        { header: 'Coverage Terms', key: 'coverage_terms', width: 32 },
        { header: 'Price', key: 'price', width: 14 },
        { header: 'Tax Rate %', key: 'tax_rate', width: 14 },
        { header: 'HSN Code', key: 'hsn', width: 14 },
        { header: 'Stock Qty', key: 'stock', width: 14 },
        { header: 'Min Order Qty', key: 'min_order_qty', width: 16 },
        { header: 'UOM', key: 'uom', width: 14 },
        { header: 'Description', key: 'description', width: 40 }
      ];

      // Style header row
      const headerRow = sheet.getRow(1);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF2563EB' }
      };
      headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
      headerRow.height = 24;

      const sampleData = [
        {
          name: 'Rotavator – Super Series',
          sku: 'SWAN-ROTA-01',
          branch: 'All Branches',
          category: 'Implement',
          sub_category: 'Rotary Tiller',
          coverage_type: 'Warranty',
          coverage_period: 12,
          coverage_period_unit: 'Months',
          coverage_terms: 'Manufacturing Defects Only',
          price: 115000,
          tax_rate: 18,
          hsn: '8432',
          stock: 15,
          min_order_qty: 1,
          uom: 'Units',
          description: 'Heavy duty super series rotavator with multi speed gearbox'
        },
        {
          name: 'Laser Land Leveller',
          sku: 'SWAN-LLL-02',
          branch: 'NSMLR',
          category: 'Land Leveller',
          sub_category: 'Dual Slope',
          coverage_type: 'Warranty',
          coverage_period: 24,
          coverage_period_unit: 'Months',
          coverage_terms: 'Manufacturing Defects Only',
          price: 325000,
          tax_rate: 18,
          hsn: '8432',
          stock: 8,
          min_order_qty: 1,
          uom: 'Units',
          description: 'Precision dual slope transmitter receiver system'
        },
        {
          name: 'Genuine Blade 28T',
          sku: 'SWAN-BLD-28',
          branch: 'All Branches',
          category: 'Spare Part',
          sub_category: 'Rotary Blades',
          coverage_type: 'Guarantee',
          coverage_period: 45,
          coverage_period_unit: 'Days',
          coverage_terms: 'Breakage & Manufacturing Defects',
          price: 650,
          tax_rate: 18,
          hsn: '843290',
          stock: 200,
          min_order_qty: 10,
          uom: 'Pcs',
          description: 'High carbon boron steel rotary tiller blades'
        },
        {
          name: 'Quick Replacement Wear Kit',
          sku: 'SWAN-KIT-07',
          branch: 'All Branches',
          category: 'Spare Part',
          sub_category: 'Fast Replacement',
          coverage_type: 'Guarantee',
          coverage_period: 7,
          coverage_period_unit: 'Days',
          coverage_terms: 'Instant 7 Days Replacement Policy',
          price: 1450,
          tax_rate: 18,
          hsn: '843290',
          stock: 80,
          min_order_qty: 5,
          uom: 'Box',
          description: '7 Days instant customer replacement spare kit'
        },
        {
          name: 'Super Seeder 8 Row',
          sku: 'SWAN-SEED-08',
          branch: 'NSTL',
          category: 'Seeder',
          sub_category: 'Direct Sowing',
          coverage_type: 'Both',
          coverage_period: 100,
          coverage_period_unit: 'Days',
          coverage_terms: 'Comprehensive 100 Days Warranty & Field Guarantee',
          price: 245000,
          tax_rate: 18,
          hsn: '8432',
          stock: 5,
          min_order_qty: 1,
          uom: 'Units',
          description: 'Next generation super seeder for direct sowing'
        },
        {
          name: 'Hydraulic Reversible MB Plough',
          sku: 'SWAN-PLOW-03',
          branch: 'All Branches',
          category: 'Plough',
          sub_category: 'Mould Board',
          coverage_type: 'Warranty',
          coverage_period: 12,
          coverage_period_unit: 'Months',
          coverage_terms: 'Manufacturing Defects Only',
          price: 95000,
          tax_rate: 18,
          hsn: '8432',
          stock: 12,
          min_order_qty: 1,
          uom: 'Units',
          description: 'Heavy duty reversible mould board plough'
        }
      ];

      sampleData.forEach(row => {
        sheet.addRow(row);
      });

      // Attach In-Cell Data Validation Dropdowns for rows 2 to 300
      for (let r = 2; r <= 300; r++) {
        // Column F: Coverage Type (Warranty / Guarantee / Both / None)
        sheet.getCell(`F${r}`).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: ['"Warranty,Guarantee,Both,None"'],
          showErrorMessage: true,
          errorTitle: 'Invalid Coverage Type',
          error: 'Please choose Warranty, Guarantee, Both, or None.'
        };
        // Column H: Coverage Duration (Days / Months / Years)
        sheet.getCell(`H${r}`).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: ['"Days,Months,Years"'],
          showErrorMessage: true,
          errorTitle: 'Invalid Coverage Duration',
          error: 'Please choose Days, Months, or Years.'
        };
        // Column K: Tax Rate %
        sheet.getCell(`K${r}`).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: ['"0,5,12,18,28"']
        };
        // Column O: UOM
        sheet.getCell(`O${r}`).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: ['"Units,Pcs,Kg,Ton,Box,Set,Nos,Mtr,Ltr"']
        };
      }

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'Product_Import_Sample_Template.xlsx');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showToast('Sample Excel template (.xlsx) with Dropdowns downloaded!');
    } catch (err) {
      console.error('Error generating Excel template:', err);
      showToast('Failed to download Excel template: ' + err.message, 'error');
    }
  };

  // --- Export Products to Excel (.xlsx) ---
  const handleExportExcel = async () => {
    if (filteredProducts.length === 0) {
      showToast('No products to export', 'error');
      return;
    }
    setIsExportingExcel(true);
    try {
      const ExcelJS = (await import('exceljs')).default;
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Products');

      sheet.columns = [
        { header: 'Status', key: 'status', width: 14 },
        { header: 'Name', key: 'name', width: 32 },
        { header: 'SKU', key: 'sku', width: 18 },
        { header: 'Branch', key: 'branch', width: 20 },
        { header: 'Category', key: 'category', width: 18 },
        { header: 'Sub-Category', key: 'sub_category', width: 18 },
        { header: 'Coverage Type', key: 'coverage_type', width: 16 },
        { header: 'Coverage Period', key: 'coverage_period', width: 16 },
        { header: 'Coverage Duration', key: 'coverage_duration', width: 18 },
        { header: 'Coverage Terms', key: 'coverage_terms', width: 26 },
        { header: 'Price (₹)', key: 'price', width: 14 },
        { header: 'Tax Rate %', key: 'tax_rate', width: 14 },
        { header: 'HSN Code', key: 'hsn', width: 14 },
        { header: 'Stock Qty', key: 'stock', width: 14 },
        { header: 'UOM', key: 'uom', width: 12 },
        { header: 'Min Order Qty', key: 'moq', width: 14 },
        { header: 'Description', key: 'description', width: 35 }
      ];

      const headerRow = sheet.getRow(1);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1E40AF' }
      };
      headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
      headerRow.height = 24;

      filteredProducts.forEach(p => {
        sheet.addRow({
          status: p.is_active !== false ? 'Active' : 'Inactive',
          name: p.name || '',
          sku: p.sku || '',
          branch: p.branch_name || 'All Branches',
          category: p.category || '',
          sub_category: p.sub_category || '',
          coverage_type: p.coverage_type || 'None',
          coverage_period: p.coverage_period !== undefined && p.coverage_period !== null ? p.coverage_period : '',
          coverage_duration: p.coverage_period_unit || 'Months',
          coverage_terms: p.coverage_terms || '',
          price: p.price || 0,
          tax_rate: p.tax_rate || 0,
          hsn: p.hsn_code || '',
          stock: p.stock_quantity || 0,
          uom: p.uom || 'Units',
          moq: p.min_order_qty || 1,
          description: p.description || ''
        });
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const dateStr = new Date().toISOString().slice(0, 10);
      link.setAttribute('download', `Products_${effectiveCompany.replace(/\s+/g, '_')}_${dateStr}.xlsx`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showToast(`Exported ${filteredProducts.length} products to Excel!`);
    } catch (err) {
      console.error('Export Excel error:', err);
      showToast('Export to Excel failed: ' + err.message, 'error');
    } finally {
      setIsExportingExcel(false);
    }
  };

  // --- Parse Products from parsed row objects ---
  const parseProductsFromRows = useCallback((rows, defaultBranch, defaultCategory) => {
    if (!Array.isArray(rows) || rows.length === 0) return [];

    return rows.map((row, idx) => {
      if (!row || typeof row !== 'object') return null;
      const keys = Object.keys(row);
      const findVal = (...patterns) => {
        for (const pattern of patterns) {
          const matchKey = keys.find(k => k && k.trim().toLowerCase().includes(pattern));
          if (matchKey && row[matchKey] !== undefined && row[matchKey] !== null) {
            const val = String(row[matchKey]).trim();
            if (val) return val;
          }
        }
        return '';
      };

      const name = findVal('product name', 'item name', 'name', 'product');
      const sku = findVal('sku', 'item code', 'product code', 'code');
      const branchVal = findVal('branch name', 'branch', 'location');
      const subCategoryVal = findVal('sub category', 'sub-category', 'subcategory', 'sub_cat', 'subcat', 'sub cat');
      // Category pattern matching - ensure we don't accidentally match sub-category column
      const matchCatKey = keys.find(k => {
        const lk = (k || '').trim().toLowerCase();
        return (lk.includes('category') || lk === 'cat') && !lk.includes('sub');
      });
      const categoryVal = (matchCatKey && row[matchCatKey] !== undefined && row[matchCatKey] !== null && String(row[matchCatKey]).trim())
        ? String(row[matchCatKey]).trim()
        : findVal('category', 'cat');

      const coverageTypeVal = findVal('coverage type', 'coverage_type', 'warranty type', 'guarantee type') || 'Warranty';
      const coveragePeriodRaw = findVal('coverage period', 'coverage_period', 'period', 'warranty period', 'guarantee period');
      const coverageTermsVal = findVal('coverage terms', 'coverage_terms', 'terms', 'warranty terms', 'guarantee terms') || 'Manufacturing Defects Only';
      const cleanCoveragePeriod = coveragePeriodRaw && !isNaN(Number(String(coveragePeriodRaw).replace(/[^0-9]/g, '')))
        ? Number(String(coveragePeriodRaw).replace(/[^0-9]/g, ''))
        : null;
      const rawLowerPeriod = String(coveragePeriodRaw || '').toLowerCase();
      const rawCoverageUnit = findVal('coverage duration', 'coverage_duration', 'duration', 'coverage unit', 'coverage_unit', 'period unit', 'period_unit', 'coverage period unit', 'coverage_period_unit', 'unit of coverage');
      let coveragePeriodUnitVal = 'Months';
      if (rawCoverageUnit) {
        const lowerUnit = rawCoverageUnit.toLowerCase();
        if (lowerUnit.includes('day') || lowerUnit === 'd') coveragePeriodUnitVal = 'Days';
        else if (lowerUnit.includes('year') || lowerUnit === 'y') coveragePeriodUnitVal = 'Years';
        else coveragePeriodUnitVal = 'Months';
      } else if (rawLowerPeriod.includes('day') || rawLowerPeriod.endsWith('d')) {
        coveragePeriodUnitVal = 'Days';
      } else if (rawLowerPeriod.includes('year') || rawLowerPeriod.endsWith('y')) {
        coveragePeriodUnitVal = 'Years';
      }

      const uom = findVal('uom', 'unit') || 'Units';
      const priceStr = findVal('base price', 'unit price', 'price', 'rate', 'mrp');
      const taxRateStr = findVal('tax rate', 'tax %', 'gst %', 'tax', 'gst');
      const hsnCode = findVal('hsn code', 'hsn');
      const stockStr = findVal('stock quantity', 'stock qty', 'stock', 'quantity', 'qty');
      const minOrderStr = findVal('min order qty', 'min order', 'moq');
      const description = findVal('description', 'desc', 'details');

      const price = !isNaN(Number(priceStr)) && Number(priceStr) >= 0 ? Number(priceStr) : 0;
      const taxRate = !isNaN(Number(taxRateStr)) && Number(taxRateStr) >= 0 ? Number(taxRateStr) : 18;
      const stockQuantity = !isNaN(Number(stockStr)) && Number(stockStr) >= 0 ? Number(stockStr) : 0;
      const minOrderQty = !isNaN(Number(minOrderStr)) && Number(minOrderStr) >= 1 ? Number(minOrderStr) : 1;

      const isValid = Boolean(name && name.length > 0);
      const issues = [];
      if (!isValid) issues.push('Missing product name');

      return {
        _id: `parsed_${idx}_${Date.now()}`,
        _rowNum: idx + 1,
        _isValid: isValid,
        _issues: issues,
        name: name || '',
        sku: sku || '',
        branch_name: branchVal || defaultBranch || 'All Branches',
        category: categoryVal || defaultCategory || 'General',
        sub_category: subCategoryVal || '',
        coverage_type: coverageTypeVal,
        coverage_period: cleanCoveragePeriod,
        coverage_period_unit: coveragePeriodUnitVal,
        coverage_terms: coverageTermsVal,
        uom: uom,
        price,
        tax_rate: taxRate,
        hsn_code: hsnCode,
        stock_quantity: stockQuantity,
        min_order_qty: minOrderQty,
        description,
        is_active: true
      };
    }).filter(p => p !== null && (p.name || p.sku));
  }, []);

  const processUploadedFile = async (file) => {
    if (!file) return;
    const lowerName = file.name.toLowerCase();
    const isXlsx = lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls');
    const isCsv = lowerName.endsWith('.csv');

    if (!isXlsx && !isCsv) {
      setImportResult({ success: false, error: 'Please select a valid Excel (.xlsx, .xls) or CSV (.csv) file.' });
      return;
    }

    setImportFile(file);
    setImportResult(null);
    setPreviewSearch('');
    setPreviewFilter('ALL');

    try {
      if (isXlsx) {
        const ExcelJS = (await import('exceljs')).default;
        const workbook = new ExcelJS.Workbook();
        const arrayBuffer = await file.arrayBuffer();
        await workbook.xlsx.load(arrayBuffer);
        const worksheet = workbook.worksheets[0];

        if (!worksheet) {
          setParsedItems([]);
          setImportResult({ success: false, error: 'The uploaded Excel file contains no worksheets.' });
          return;
        }

        const worksheetHeaders = [];
        worksheet.getRow(1).eachCell((cell, colNumber) => {
          const val = cell.value ? String(cell.value).trim().toLowerCase() : '';
          worksheetHeaders[colNumber] = val;
        });

        const rawRows = [];
        worksheet.eachRow((row, rowNumber) => {
          if (rowNumber === 1) return; // skip header
          const rowData = {};
          row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
            const header = worksheetHeaders[colNumber];
            if (header) {
              let val = cell.value;
              if (val instanceof Date) {
                val = val.toISOString().split('T')[0];
              } else if (val && typeof val === 'object' && val.text) {
                val = val.text;
              } else if (val && typeof val === 'object' && val.result !== undefined) {
                val = val.result;
              }
              rowData[header] = val !== null && val !== undefined ? String(val).trim() : '';
            }
          });
          if (Object.values(rowData).some(v => v !== '')) {
            rawRows.push(rowData);
          }
        });

        const parsed = parseProductsFromRows(rawRows, importBranch, importCategory);
        setParsedItems(parsed);
        if (parsed.length === 0) {
          setImportResult({
            success: false,
            error: 'No valid products could be detected. Header row must contain "Name" or "Product Name".'
          });
        }
      } else {
        // CSV parsing
        Papa.parse(file, {
          header: true,
          skipEmptyLines: 'greedy',
          complete: (results) => {
            if (!results.data || results.data.length === 0) {
              setParsedItems([]);
              setImportResult({ success: false, error: 'The uploaded CSV file is empty.' });
              return;
            }
            const parsed = parseProductsFromRows(results.data, importBranch, importCategory);
            setParsedItems(parsed);
            if (parsed.length === 0) {
              setImportResult({
                success: false,
                error: 'No valid products could be detected. Header row must contain "Name" or "Product Name".'
              });
            }
          },
          error: (err) => {
            setImportResult({ success: false, error: `Failed to read CSV: ${err.message}` });
          }
        });
      }
    } catch (err) {
      console.error('File parsing error:', err);
      setImportResult({ success: false, error: `Error reading file: ${err.message}` });
    }
  };

  const handleParseRawText = () => {
    if (!importText.trim()) {
      setImportResult({ success: false, error: 'Please enter or paste CSV text first.' });
      return;
    }
    const res = Papa.parse(importText.trim(), { header: true, skipEmptyLines: 'greedy' });
    if (!res.data || res.data.length === 0) {
      setParsedItems([]);
      setImportResult({ success: false, error: 'No data rows found in pasted text.' });
      return;
    }
    const parsed = parseProductsFromRows(res.data, importBranch, importCategory);
    setParsedItems(parsed);
    if (parsed.length === 0) {
      setImportResult({ success: false, error: 'No valid products found. Header must contain "Name".' });
    } else {
      setImportResult(null);
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      processUploadedFile(file);
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      processUploadedFile(file);
    }
  };

  const handleOpenImportModal = () => {
    setShowImportModal(true);
    setImportMode('file');
    setImportFile(null);
    setParsedItems([]);
    setImportResult(null);
    setImportText('');
    setPreviewSearch('');
    setPreviewFilter('ALL');
    setShowSampleDropdown(false);
    setIsDragging(false);
  };

  const handleCloseImportModal = () => {
    setShowImportModal(false);
    setImportFile(null);
    setParsedItems([]);
    setImportResult(null);
    setImportText('');
    setPreviewSearch('');
    setPreviewFilter('ALL');
    setShowSampleDropdown(false);
    setIsDragging(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // --- Confirm & Upload All Valid Products ---
  const handleConfirmImport = async () => {
    const validItems = parsedItems.filter(p => p._isValid);
    if (validItems.length === 0) {
      setImportResult({ success: false, error: 'No valid products to import. Please ensure products have a Name.' });
      return;
    }

    setImporting(true);
    setImportResult(null);

    try {
      const cleanItems = validItems.map(p => {
        const rawBranch = p.branch_name || importBranch;
        const matchedBranch = resolveBranchRecord(rawBranch, p.branch_id, branches);
        return {
          name: p.name,
          sku: p.sku,
          tenant_id: matchedBranch?.tenant_id || branches[0]?.tenant_id || null,
          branch_id: matchedBranch ? (matchedBranch.id || matchedBranch.branch_code) : (isUniversalBranchValue(rawBranch) ? 'ALL' : null),
          branch_name: matchedBranch ? matchedBranch.branch_name : (rawBranch || 'All Branches'),
          category: p.category || importCategory,
          sub_category: p.sub_category || '',
          coverage_type: p.coverage_type || 'Warranty',
          coverage_period: p.coverage_period,
          coverage_period_unit: p.coverage_period_unit || 'Months',
          coverage_terms: p.coverage_terms || 'Manufacturing Defects Only',
          uom: p.uom || 'Units',
          price: p.price || 0,
          tax_rate: p.tax_rate ?? 18,
          hsn_code: p.hsn_code || '',
          stock_quantity: p.stock_quantity || 0,
          min_order_qty: p.min_order_qty || 1,
          description: p.description || '',
          is_active: true
        };
      });

      const res = await importTenantProducts(cleanItems, effectiveCompany, importBranch);
      if (res.success) {
        setImportResult({ success: true, count: res.count });
        showToast(res.message || `Successfully imported ${res.count} products!`);
        setTimeout(() => {
          handleCloseImportModal();
          loadInitialData();
        }, 1300);
      } else {
        setImportResult({ success: false, error: res.error || 'Failed to import products.' });
      }
    } catch (err) {
      setImportResult({ success: false, error: err.message || 'Import failed unexpectedly.' });
    } finally {
      setImporting(false);
    }
  };

  // Preview filtering calculations
  const displayedPreviewRows = useMemo(() => {
    return parsedItems.filter(p => {
      if (previewFilter === 'VALID' && !p._isValid) return false;
      if (previewFilter === 'ISSUES' && p._isValid) return false;
      if (previewSearch.trim()) {
        const q = previewSearch.toLowerCase().trim();
        const matchesName = (p.name || '').toLowerCase().includes(q);
        const matchesSku = (p.sku || '').toLowerCase().includes(q);
        const matchesCat = (p.category || '').toLowerCase().includes(q);
        const matchesSubCat = (p.sub_category || '').toLowerCase().includes(q);
        const matchesBranch = (p.branch_name || '').toLowerCase().includes(q);
        if (!matchesName && !matchesSku && !matchesCat && !matchesSubCat && !matchesBranch) return false;
      }
      return true;
    });
  }, [parsedItems, previewFilter, previewSearch]);

  const previewValidCount = useMemo(() => parsedItems.filter(p => p._isValid).length, [parsedItems]);
  const previewIssuesCount = useMemo(() => parsedItems.filter(p => !p._isValid).length, [parsedItems]);

  // --- Filtered Products List ---
  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      // 1. Branch filter (supports branch_name, branch_code, custom_code/legacy_code, and branch_id aliases)
      if (!productMatchesBranchSelection(p, selectedBranch, branches)) {
        return false;
      }

      // 2. Category filter
      if (selectedCategory !== 'ALL') {
        if ((p.category || '').toLowerCase() !== selectedCategory.toLowerCase()) {
          return false;
        }
      }

      // 3. Status filter
      if (statusFilter === 'ACTIVE' && p.is_active === false) return false;
      if (statusFilter === 'INACTIVE' && p.is_active !== false) return false;

      // 4. Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchName = (p.name || '').toLowerCase().includes(q);
        const matchSku = (p.sku || '').toLowerCase().includes(q);
        const matchCat = (p.category || '').toLowerCase().includes(q);
        const matchSubCat = (p.sub_category || '').toLowerCase().includes(q);
        const matchCoverageType = (p.coverage_type || '').toLowerCase().includes(q);
        const matchCoverageTerms = (p.coverage_terms || '').toLowerCase().includes(q);
        const matchHsn = (p.hsn_code || '').toLowerCase().includes(q);
        const matchDesc = (p.description || '').toLowerCase().includes(q);
        return matchName || matchSku || matchCat || matchSubCat || matchCoverageType || matchCoverageTerms || matchHsn || matchDesc;
      }

      return true;
    });
  }, [products, branches, selectedBranch, selectedCategory, statusFilter, searchQuery]);

  // Paginated slice for table display
  const paginatedProducts = useMemo(() => {
    if (pageSize === 100000) return filteredProducts;
    const start = (currentPage - 1) * pageSize;
    return filteredProducts.slice(start, start + pageSize);
  }, [filteredProducts, currentPage, pageSize]);

  // Unique categories in data
  const availableCategories = useMemo(() => {
    const set = new Set(DEFAULT_CATEGORIES);
    products.forEach(p => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set);
  }, [products]);

  // Format INR Currency
  const formatINR = (val) => {
    const num = Number(val) || 0;
    return `₹${num.toLocaleString('en-IN')}`;
  };

  // Format IST Date
  const formatISTDate = (isoStr) => {
    if (!isoStr) return '-';
    try {
      const d = new Date(isoStr);
      return d.toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      });
    } catch (_) {
      return isoStr;
    }
  };

  return (
    <div data-settings-page="" className="box-border min-h-full w-full min-w-0 bg-transparent p-0">
      {/* Toast Notification */}
      {toastMessage && (
        <div
          className={`fixed right-6 top-5 z-[9999] flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold text-white shadow-lg ${
            toastMessage.type === 'error' ? 'bg-red-500' : 'bg-emerald-500'
          }`}
        >
          {toastMessage.type === 'error' ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Page Title & Stats Card */}
      <div className="crm-saas-card mb-5 rounded-2xl border border-solid border-view-border bg-view-surface px-5 py-5 shadow-xs sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-blue-500 to-blue-700 text-white shadow-md shadow-blue-500/25">
              <Package size={24} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="m-0 text-xl font-bold tracking-tight text-view-text">
                  Product List & Catalog
                </h2>
                <span className="rounded-full border border-solid border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)] px-2.5 py-0.5 text-xs font-semibold text-[var(--spc-view-info)]">
                  {effectiveCompany}
                </span>
              </div>
              <p className="hidden md:block m-0 mt-1 text-[0.825rem] text-view-muted">
                Manage items, machinery, spare parts, rates, and stock allocations across all workspace branches.
              </p>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <button
              onClick={handleRefresh}
              disabled={refreshing}
              title="Refresh Products"
              className="crm-saas-btn-secondary inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-solid border-view-border bg-view-surface px-3.5 py-2 text-[0.825rem] font-semibold text-view-muted transition-colors hover:bg-view-raised hover:text-view-text disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} />
              <span>Refresh</span>
            </button>

            {/* Export Dropdown */}
            <div className="relative" ref={exportDropdownRef}>
              <button
                type="button"
                onClick={() => setShowExportDropdown(prev => !prev)}
                className="crm-saas-btn-secondary inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-solid border-view-border bg-view-surface px-3.5 py-2 text-[0.825rem] font-semibold text-view-text transition-colors hover:bg-view-raised"
              >
                <Download size={15} />
                <span>Export</span>
                <ChevronDown size={14} />
              </button>

              {showExportDropdown && (
                <div className="absolute right-0 top-full z-50 mt-1.5 min-w-[195px] overflow-hidden rounded-xl border border-solid border-view-border bg-view-surface shadow-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setShowExportDropdown(false);
                      handleExportExcel();
                    }}
                    disabled={isExportingExcel}
                    className="flex w-full cursor-pointer items-center gap-2.5 border-0 bg-transparent px-3.5 py-2.5 text-left text-[0.8rem] font-semibold text-view-text transition-colors hover:bg-view-raised disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <FileSpreadsheet size={16} className="shrink-0 text-[var(--spc-view-success)]" />
                    <span>Export to Excel (.xlsx)</span>
                  </button>
                  <div className="h-px bg-view-border" />
                  <button
                    type="button"
                    onClick={() => {
                      setShowExportDropdown(false);
                      handleExportCSV();
                    }}
                    className="flex w-full cursor-pointer items-center gap-2.5 border-0 bg-transparent px-3.5 py-2.5 text-left text-[0.8rem] font-semibold text-view-text transition-colors hover:bg-view-raised"
                  >
                    <Download size={16} className="shrink-0 text-[var(--spc-view-info)]" />
                    <span>Export to CSV (.csv)</span>
                  </button>
                </div>
              )}
            </div>

            {/* Import Button */}
            <button
              onClick={handleOpenImportModal}
              className="crm-saas-btn-secondary inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-solid border-view-border bg-view-surface px-3.5 py-2 text-[0.825rem] font-semibold text-view-text transition-colors hover:bg-view-raised"
            >
              <Upload size={15} />
              <span>Import (CSV / Excel)</span>
            </button>

            {selectedProductIds.length > 0 && (
              <button
                type="button"
                onClick={() => setShowBulkDeleteConfirm(true)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-red-600 px-4 py-2 text-[0.825rem] font-semibold tabular-nums text-white shadow-sm shadow-red-600/30 transition-colors hover:bg-red-700"
              >
                <Trash2 size={15} />
                <span>Delete Selected ({selectedProductIds.length})</span>
              </button>
            )}

            <button
              className="crm-saas-btn-primary inline-flex cursor-pointer items-center gap-1.5 rounded-xl border-0 bg-[var(--spc-view-action)] px-4.5 py-2 text-[0.825rem] font-semibold text-white shadow-sm transition-all hover:bg-[var(--spc-view-action-hover)]"
              onClick={handleOpenAddModal}
            >
              <Plus size={16} />
              <span>Add Product</span>
            </button>
          </div>
        </div>

        {/* Quick Summary Pill Bar */}
        <div className="mt-3 md:mt-5 grid grid-cols-2 gap-2 md:gap-3.5 border-0 border-t border-solid border-view-border pt-3 md:pt-4 lg:grid-cols-4">
          <div className="crm-saas-card-interactive rounded-xl border border-solid border-view-border bg-view-raised px-2.5 py-2 md:px-3.5 md:py-2.5">
            <div className="text-xs font-semibold text-view-muted">Total Products</div>
            <div className="mt-0.5 text-lg md:text-xl font-bold tabular-nums text-view-text">{products.length}</div>
          </div>
          <div className="crm-saas-card-interactive rounded-xl border border-solid border-[var(--spc-view-success-border)] bg-[var(--spc-view-success-bg)] px-2.5 py-2 md:px-3.5 md:py-2.5">
            <div className="text-xs font-semibold text-[var(--spc-view-success)]">Active Catalog</div>
            <div className="mt-0.5 text-lg md:text-xl font-bold tabular-nums text-[var(--spc-view-success)]">
              {products.filter(p => p.is_active !== false).length}
            </div>
          </div>
          <div className="crm-saas-card-interactive rounded-xl border border-solid border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)] px-2.5 py-2 md:px-3.5 md:py-2.5">
            <div className="text-xs font-semibold text-[var(--spc-view-info)]">Registered Branches</div>
            <div className="mt-0.5 text-lg md:text-xl font-bold tabular-nums text-[var(--spc-view-info)]">
              {branches.length > 0 ? branches.length : 1}
            </div>
          </div>
          <div className="crm-saas-card-interactive rounded-xl border border-solid border-[var(--spc-view-violet-border)] bg-[var(--spc-view-violet-bg)] px-2.5 py-2 md:px-3.5 md:py-2.5">
            <div className="text-xs font-semibold text-[var(--spc-view-violet)]">Product Categories</div>
            <div className="mt-0.5 text-lg md:text-xl font-bold tabular-nums text-[var(--spc-view-violet)]">
              {new Set(products.map(p => p.category || 'General')).size}
            </div>
          </div>
        </div>
      </div>

      {/* Filter and Control Bar */}
      <div className="crm-saas-card mb-3 md:mb-4 flex flex-wrap items-center gap-2 md:gap-3 rounded-xl border border-solid border-view-border bg-view-surface px-3 py-2.5 md:px-5 md:py-3.5 shadow-xs">
        {/* Search */}
        <div className="flex w-full sm:w-auto sm:min-w-[220px] flex-1 sm:basis-[240px] items-center gap-2 rounded-xl border border-solid border-view-border bg-view-raised px-3 py-1.5 focus-within:border-accent">
          <Search size={16} className="shrink-0 text-view-muted" />
          <input
            type="text"
            placeholder="Search by name, SKU, HSN, or details..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full border-0 bg-transparent text-[0.825rem] text-view-text outline-none placeholder:text-view-muted"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="flex cursor-pointer items-center justify-center border-0 bg-transparent p-0 text-view-muted hover:text-view-text"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {/* Branch Filter (TENANT'S BRANCH-WISE FILTER) */}
        <div className="flex items-center gap-1.5 min-w-[200px]">
          <Building2 size={16} className="shrink-0 text-view-muted" />
          <UniversalBranchSelect
            mode="filter"
            valueField="name"
            compact
            value={selectedBranch}
            onChange={(val) => setSelectedBranch(val)}
            branches={branches}
            allValue="ALL"
            allLabel="All Branches (Universal View)"
            title="BRANCH FILTER"
            portalZIndex={110050}
          />
        </div>

        {/* Category Filter */}
        <div className="flex items-center gap-1.5">
          <Layers size={16} className="shrink-0 text-view-muted" />
          <select
            className="crm-saas-input cursor-pointer rounded-xl border border-solid border-view-border bg-view-raised px-3 py-2 text-[0.825rem] font-medium text-view-text"
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
          >
            <option value="ALL">📁 All Categories</option>
            {availableCategories.map(cat => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>
        </div>

        {/* Status Filter */}
        <select
          className="crm-saas-input cursor-pointer rounded-xl border border-solid border-view-border bg-view-raised px-3 py-2 text-[0.825rem] font-medium text-view-text"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="ALL">⚡ All Status</option>
          <option value="ACTIVE">🟢 Active Only</option>
          <option value="INACTIVE">🔴 Inactive Only</option>
        </select>

        {/* Column Reset Hint */}
        <div className="ml-auto text-xs text-view-muted">
          💡 Double-click column divider to reset width
        </div>
      </div>

      {/* Main Table Card */}
      <div className="crm-saas-card overflow-hidden rounded-2xl border border-solid border-view-border bg-view-surface shadow-xs">
        {loading ? (
          <div className="px-8 py-16 text-center text-view-muted">
            <div className="mx-auto mb-4 h-9 w-9 animate-spin rounded-full border-[3px] border-solid border-view-border border-t-accent" />
            <div className="text-[0.9rem] font-medium">Loading workspace products...</div>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="px-8 py-16 text-center text-view-muted">
            <Package size={44} className="mx-auto mb-4 block text-view-muted opacity-70" />
            <h3 className="m-0 mb-2 text-lg font-semibold text-view-text">No Products Found</h3>
            <p className="m-0 mb-6 text-[0.85rem] text-view-muted">
              {searchQuery || selectedBranch !== 'ALL' || selectedCategory !== 'ALL' || statusFilter !== 'ALL'
                ? 'No products matched your active filters. Try resetting the search or filters.'
                : 'No products added to this workspace yet. Click below to add your first branch product.'}
            </p>
            <button
              className="crm-saas-btn-primary inline-flex cursor-pointer items-center gap-1.5 rounded-xl border-0 bg-[var(--spc-view-action)] px-5 py-2 text-[0.85rem] font-semibold text-white transition-all hover:bg-[var(--spc-view-action-hover)]"
              onClick={handleOpenAddModal}
            >
              <Plus size={16} />
              <span>Add First Product</span>
            </button>
          </div>
        ) : (
          <>
            <div className="relative max-h-[clamp(16rem,60dvh,56rem)] w-full overflow-auto">
            <table
              data-column-resize-managed="true"
              className="w-full table-fixed border-separate border-spacing-0 text-left text-[0.825rem]"
              style={{ minWidth: getTotalTableWidth() }}
            >
              <thead className="sticky top-0 z-10">
                <tr className="bg-view-raised font-semibold text-view-muted">
                  {/* Select All Checkbox */}
                  <th
                    className="sticky top-0 z-10 min-w-[45px] bg-view-raised px-3 py-3 text-center shadow-[inset_0_-1px_0_var(--spc-view-border)]"
                    style={{ width: colWidths.select }}
                  >
                    <input
                      type="checkbox"
                      checked={paginatedProducts.length > 0 && paginatedProducts.every(p => selectedProductIds.includes(p.id))}
                      onChange={handleToggleSelectAll}
                      className="h-[15px] w-[15px] cursor-pointer border border-solid border-view-border accent-accent"
                    />
                    <ColumnResizer colKey="select" isResizing={resizingCol === 'select'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>

                  {/* Status Col */}
                  <th
                    className="sticky top-0 z-10 min-w-[70px] bg-view-raised px-4 py-3 shadow-[inset_0_-1px_0_var(--spc-view-border)]"
                    style={{ width: colWidths.status }}
                  >
                    Status
                    <ColumnResizer colKey="status" isResizing={resizingCol === 'status'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>

                  {/* Name Col */}
                  <th
                    className="sticky top-0 z-10 min-w-[140px] bg-view-raised px-4 py-3 shadow-[inset_0_-1px_0_var(--spc-view-border)]"
                    style={{ width: colWidths.name }}
                  >
                    Product Name
                    <ColumnResizer colKey="name" isResizing={resizingCol === 'name'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>

                  {/* SKU Col */}
                  <th
                    className="sticky top-0 z-10 min-w-[90px] bg-view-raised px-4 py-3 shadow-[inset_0_-1px_0_var(--spc-view-border)]"
                    style={{ width: colWidths.sku }}
                  >
                    SKU / Code
                    <ColumnResizer colKey="sku" isResizing={resizingCol === 'sku'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>

                  {/* Branch Col */}
                  <th
                    className="sticky top-0 z-10 min-w-[120px] bg-view-raised px-4 py-3 shadow-[inset_0_-1px_0_var(--spc-view-border)]"
                    style={{ width: colWidths.branch }}
                  >
                    Branch / Location
                    <ColumnResizer colKey="branch" isResizing={resizingCol === 'branch'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>

                  {/* Category Col */}
                  <th
                    className="sticky top-0 z-10 min-w-[100px] bg-view-raised px-4 py-3 shadow-[inset_0_-1px_0_var(--spc-view-border)]"
                    style={{ width: colWidths.category }}
                  >
                    Category
                    <ColumnResizer colKey="category" isResizing={resizingCol === 'category'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>

                  {/* Sub-Category Col */}
                  <th
                    className="sticky top-0 z-10 min-w-[100px] bg-view-raised px-4 py-3 shadow-[inset_0_-1px_0_var(--spc-view-border)]"
                    style={{ width: colWidths.subcategory }}
                  >
                    Sub-Category
                    <ColumnResizer colKey="subcategory" isResizing={resizingCol === 'subcategory'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>

                  {/* Coverage Type Col */}
                  <th
                    className="sticky top-0 z-10 min-w-[115px] bg-view-raised px-4 py-3 shadow-[inset_0_-1px_0_var(--spc-view-border)]"
                    style={{ width: colWidths.coverage_type }}
                  >
                    Coverage Type
                    <ColumnResizer colKey="coverage_type" isResizing={resizingCol === 'coverage_type'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>

                  {/* Coverage Period Col */}
                  <th
                    className="sticky top-0 z-10 min-w-[120px] bg-view-raised px-4 py-3 text-center shadow-[inset_0_-1px_0_var(--spc-view-border)]"
                    style={{ width: colWidths.coverage_period }}
                  >
                    Coverage Period
                    <ColumnResizer colKey="coverage_period" isResizing={resizingCol === 'coverage_period'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>

                  {/* Coverage Terms Col */}
                  <th
                    className="sticky top-0 z-10 min-w-[140px] bg-view-raised px-4 py-3 shadow-[inset_0_-1px_0_var(--spc-view-border)]"
                    style={{ width: colWidths.coverage_terms }}
                  >
                    Coverage Terms
                    <ColumnResizer colKey="coverage_terms" isResizing={resizingCol === 'coverage_terms'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>

                  {/* Price Col */}
                  <th
                    className="sticky top-0 z-10 min-w-[100px] bg-view-raised px-4 py-3 text-right shadow-[inset_0_-1px_0_var(--spc-view-border)]"
                    style={{ width: colWidths.price }}
                  >
                    Base Price
                    <ColumnResizer colKey="price" isResizing={resizingCol === 'price'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>

                  {/* Tax Col */}
                  <th
                    className="sticky top-0 z-10 min-w-[70px] bg-view-raised px-4 py-3 text-center shadow-[inset_0_-1px_0_var(--spc-view-border)]"
                    style={{ width: colWidths.tax }}
                  >
                    GST %
                    <ColumnResizer colKey="tax" isResizing={resizingCol === 'tax'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>

                  {/* HSN Col */}
                  <th
                    className="sticky top-0 z-10 min-w-[80px] bg-view-raised px-4 py-3 shadow-[inset_0_-1px_0_var(--spc-view-border)]"
                    style={{ width: colWidths.hsn }}
                  >
                    HSN
                    <ColumnResizer colKey="hsn" isResizing={resizingCol === 'hsn'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>

                  {/* Stock Col */}
                  <th
                    className="sticky top-0 z-10 min-w-[80px] bg-view-raised px-4 py-3 text-center shadow-[inset_0_-1px_0_var(--spc-view-border)]"
                    style={{ width: colWidths.stock }}
                  >
                    Stock
                    <ColumnResizer colKey="stock" isResizing={resizingCol === 'stock'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>

                  {/* UOM Col */}
                  <th
                    className="sticky top-0 z-10 min-w-[70px] bg-view-raised px-4 py-3 shadow-[inset_0_-1px_0_var(--spc-view-border)]"
                    style={{ width: colWidths.uom }}
                  >
                    UOM
                    <ColumnResizer colKey="uom" isResizing={resizingCol === 'uom'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>

                  {/* Updated At Col */}
                  <th
                    className="sticky top-0 z-10 min-w-[100px] bg-view-raised px-4 py-3 shadow-[inset_0_-1px_0_var(--spc-view-border)]"
                    style={{ width: colWidths.updated }}
                  >
                    Last Updated
                    <ColumnResizer colKey="updated" isResizing={resizingCol === 'updated'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>

                  {/* Actions Col */}
                  <th className="sticky top-0 z-10 min-w-[90px] bg-view-raised px-4 py-3 text-center shadow-[inset_0_-1px_0_var(--spc-view-border)]">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {paginatedProducts.map((p, idx) => {
                  const displayBranch = getDisplayBranchName(p, branches);
                  const isUniversal = displayBranch === 'All Branches';
                  const branchRec = isUniversal ? null : resolveBranchRecord(p.branch_name, p.branch_id, branches);
                  const branchBadge = isUniversal
                    ? 'All Branches'
                    : (formatBranchStandard(branchRec || displayBranch, branches) || displayBranch);
                  const branchTip = isUniversal
                    ? 'All Branches'
                    : (formatBranchTooltip(branchRec || displayBranch, branches) || displayBranch);
                  const isActive = p.is_active !== false;
                  const isDayUnit = (p.coverage_period_unit || '').toLowerCase().startsWith('day');
                  const coverageBadgeClass =
                    p.coverage_type === 'Warranty'
                      ? 'border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)]'
                      : p.coverage_type === 'Guarantee'
                        ? 'border-[var(--spc-view-violet-border)] bg-[var(--spc-view-violet-bg)] text-[var(--spc-view-violet)]'
                        : 'border-[var(--spc-view-success-border)] bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)]';
                  return (
                    <tr
                      key={p.id || p.sku || idx}
                      className="transition-colors odd:bg-view-surface even:bg-view-raised/35 hover:bg-[var(--spc-view-info-bg)]"
                    >
                      {/* Checkbox */}
                      <td
                        className="border-0 border-b border-solid border-view-border px-3 py-3 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={selectedProductIds.includes(p.id)}
                          onChange={() => handleToggleSelectProduct(p.id)}
                          className="h-[15px] w-[15px] cursor-pointer border border-solid border-view-border accent-accent"
                        />
                      </td>

                      {/* Status */}
                      <td className="border-0 border-b border-solid border-view-border px-4 py-3">
                        <button
                          onClick={() => handleToggleStatus(p)}
                          title="Click to toggle status"
                          className={`inline-flex cursor-pointer items-center gap-1 rounded-full border border-solid px-2 py-0.5 text-[0.725rem] font-semibold transition-opacity hover:opacity-85 ${
                            isActive
                              ? 'border-[var(--spc-view-success-border)] bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)]'
                              : 'border-[var(--spc-view-danger-border)] bg-[var(--spc-view-danger-bg)] text-[var(--spc-view-danger)]'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isActive ? 'bg-emerald-500' : 'bg-rose-500'
                            }`}
                          />
                          {isActive ? 'Active' : 'Inactive'}
                        </button>
                      </td>

                      {/* Name */}
                      <td className="border-0 border-b border-solid border-view-border px-4 py-3 font-semibold text-view-text">
                        <div className="flex flex-col">
                          <span>{p.name}</span>
                          {p.description && (
                            <span className="mt-0.5 max-w-[220px] truncate text-[0.725rem] font-normal text-view-muted">
                              {p.description}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* SKU */}
                      <td className="border-0 border-b border-solid border-view-border px-4 py-3 font-mono text-[0.8rem] tabular-nums text-view-muted">
                        {p.sku || '-'}
                      </td>

                      {/* Branch */}
                      <td className="border-0 border-b border-solid border-view-border px-4 py-3">
                        <span
                          title={branchTip}
                          className={`inline-flex items-center gap-1 rounded-md border border-solid px-2 py-0.5 text-xs whitespace-nowrap font-mono font-semibold ${
                            isUniversal
                              ? 'border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)]'
                              : 'border-[var(--spc-view-warning-border)] bg-[var(--spc-view-warning-bg)] text-[var(--spc-view-warning)]'
                          }`}
                        >
                          <Building2 size={12} className="shrink-0" />
                          {branchBadge}
                        </span>
                      </td>

                      {/* Category */}
                      <td className="border-0 border-b border-solid border-view-border px-4 py-3 text-view-text">
                        <span className="rounded bg-view-raised px-1.5 py-0.5 text-xs text-view-muted">
                          {p.category || 'General'}
                        </span>
                      </td>

                      {/* Sub-Category */}
                      <td className="border-0 border-b border-solid border-view-border px-4 py-3 text-view-text">
                        <span className="rounded border border-solid border-view-border bg-view-raised px-1.5 py-0.5 text-xs text-view-muted">
                          {p.sub_category || '-'}
                        </span>
                      </td>

                      {/* Coverage Type */}
                      <td className="border-0 border-b border-solid border-view-border px-4 py-3">
                        {p.coverage_type && p.coverage_type !== 'None' ? (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border border-solid px-2 py-0.5 text-xs font-semibold ${coverageBadgeClass}`}
                          >
                            <ShieldCheck size={12} className="shrink-0" />
                            {p.coverage_type}
                          </span>
                        ) : (
                          <span className="rounded-full border border-solid border-view-border bg-view-raised px-2 py-0.5 text-xs font-medium text-view-muted">
                            {p.coverage_type || 'None'}
                          </span>
                        )}
                      </td>

                      {/* Coverage Period */}
                      <td className="border-0 border-b border-solid border-view-border px-4 py-3 text-center">
                        {p.coverage_period !== undefined && p.coverage_period !== null && p.coverage_period !== '' ? (
                          <span
                            className={`inline-block rounded-md border border-solid px-2 py-0.5 text-xs font-semibold tabular-nums ${
                              isDayUnit
                                ? 'border-[var(--spc-view-warning-border)] bg-[var(--spc-view-warning-bg)] text-[var(--spc-view-warning)]'
                                : 'border-view-border bg-view-raised text-view-text'
                            }`}
                          >
                            {formatCoveragePeriodDisplay(p.coverage_period, p.coverage_period_unit)}
                          </span>
                        ) : (
                          <span className="text-view-muted">-</span>
                        )}
                      </td>

                      {/* Coverage Terms */}
                      <td className="border-0 border-b border-solid border-view-border px-4 py-3 text-[0.8rem] text-view-text">
                        {p.coverage_terms ? (
                          <span
                            title={p.coverage_terms}
                            className="inline-block max-w-[180px] truncate align-bottom"
                          >
                            {p.coverage_terms}
                          </span>
                        ) : (
                          <span className="text-view-muted">-</span>
                        )}
                      </td>

                      {/* Price */}
                      <td className="border-0 border-b border-solid border-view-border px-4 py-3 text-right font-semibold tabular-nums text-view-text">
                        {formatINR(p.price)}
                      </td>

                      {/* GST */}
                      <td className="border-0 border-b border-solid border-view-border px-4 py-3 text-center tabular-nums text-view-muted">
                        {p.tax_rate ?? 12}%
                      </td>

                      {/* HSN */}
                      <td className="border-0 border-b border-solid border-view-border px-4 py-3 font-mono tabular-nums text-view-muted">
                        {p.hsn_code || '-'}
                      </td>

                      {/* Stock */}
                      <td className="border-0 border-b border-solid border-view-border px-4 py-3 text-center">
                        <span
                          className={`font-semibold tabular-nums ${
                            Number(p.stock_quantity) > 0 ? 'text-view-text' : 'text-view-muted'
                          }`}
                        >
                          {p.stock_quantity ?? 0}
                        </span>
                      </td>

                      {/* UOM */}
                      <td className="border-0 border-b border-solid border-view-border px-4 py-3 text-view-muted">
                        {p.uom || 'Units'}
                      </td>

                      {/* Last Updated */}
                      <td className="border-0 border-b border-solid border-view-border px-4 py-3 text-xs tabular-nums text-view-muted">
                        {formatISTDate(p.updated_at || p.created_at)}
                      </td>

                      {/* Actions */}
                      <td className="border-0 border-b border-solid border-view-border px-4 py-3 text-center">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => handleOpenEditModal(p)}
                            title="Edit Product"
                            className="inline-flex cursor-pointer items-center justify-center rounded-md border border-solid border-view-border bg-view-surface px-1.5 py-1 text-[var(--spc-view-info)] transition-colors hover:bg-[var(--spc-view-info-bg)]"
                          >
                            <Edit3 size={14} />
                          </button>
                          <button
                            onClick={() => setDeletingProductId(p.id)}
                            title="Delete Product"
                            className="inline-flex cursor-pointer items-center justify-center rounded-md border border-solid border-[var(--spc-view-danger-border)] bg-[var(--spc-view-danger-bg)] px-1.5 py-1 text-[var(--spc-view-danger)] transition-opacity hover:opacity-80"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Unified Standard Table Pagination */}
          <StandardTablePagination
            currentPage={currentPage}
            totalRecords={filteredProducts.length}
            pageSize={pageSize === 'All' ? 100000 : Number(pageSize || 25)}
            onPageChange={setCurrentPage}
            onPageSizeChange={(newSize) => {
              setPageSize(newSize);
              setCurrentPage(1);
            }}
            style={{ borderTop: '1px solid var(--spc-view-border)', background: 'var(--spc-view-surface)', borderRadius: '0 0 1rem 1rem' }}
          />
        </>
      )}
      </div>

      {/* --- ADD / EDIT PRODUCT MODAL --- */}
      {showAddEditModal && (
        <div className="crm-saas-modal-backdrop z-[10000] p-4 sm:p-6">
          <div
            data-panel-dialog=""
            className="crm-saas-modal flex max-h-[90vh] w-full max-w-[620px] flex-col overflow-hidden rounded-2xl border border-solid border-view-border bg-view-surface text-view-text shadow-2xl"
          >
            {/* Modal Header */}
            <div
              data-panel-toolbar=""
              className="flex items-center justify-between border-0 border-b border-solid border-view-border bg-view-raised px-6 py-5"
            >
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)]">
                  <Package size={20} />
                </div>
                <div>
                  <h3 className="m-0 text-[1.1rem] font-bold text-view-text">
                    {editingProduct ? 'Edit Product' : 'Add New Product'}
                  </h3>
                  <p className="m-0 mt-0.5 text-[0.775rem] text-view-muted">
                    Branch allocation and catalog pricing for {effectiveCompany}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowAddEditModal(false)}
                className="flex cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent p-1 text-view-muted transition-colors hover:bg-view-surface hover:text-view-text"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Form Body */}
            <form onSubmit={handleSaveProduct} className="flex flex-col gap-4 overflow-y-auto p-6">
              {formError && (
                <div className="flex items-center gap-2 rounded-lg border border-solid border-[var(--spc-view-danger-border)] bg-[var(--spc-view-danger-bg)] px-3.5 py-2.5 text-[0.825rem] text-[var(--spc-view-danger)]">
                  <AlertCircle size={16} className="shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Branch Selector (Core Branch-wise Feature) */}
              <div>
                <label className="mb-1 block text-[0.8rem] font-semibold text-view-text">
                  Target Branch Location *
                </label>
                <UniversalBranchSelect
                  mode="filter"
                  valueField="name"
                  value={formData.branchName}
                  onChange={(val) => setFormData(prev => ({ ...prev, branchName: val }))}
                  branches={branches}
                  extraBottomOptions={
                    formData.branchName &&
                    formData.branchName !== 'All Branches' &&
                    !branches.some(b => b.branch_name === formData.branchName)
                      ? [{ value: formData.branchName, label: formData.branchName }]
                      : []
                  }
                  allValue="All Branches"
                  allLabel="All Branches (Universal / Workspace Default)"
                  title="TARGET BRANCH LOCATION"
                  portalZIndex={110050}
                />
                <span className="mt-0.5 block text-[0.725rem] text-view-muted">
                  Select whether this product applies across the entire company or is restricted to a specific branch.
                </span>
              </div>

              {/* Product Name */}
              <div>
                <label className="mb-1 block text-[0.8rem] font-semibold text-view-text">
                  Product Name *
                </label>
                <input
                  className="crm-saas-input box-border w-full rounded-xl border border-solid border-view-border bg-view-surface px-3 py-2 text-[0.85rem] text-view-text"
                  type="text"
                  required
                  placeholder="e.g. Rotavator – Super Series, Laser Land Leveller"
                  value={formData.name}
                  onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
                />
              </div>

              {/* SKU, Category & Sub-Category (3 cols) */}
              <div data-form-grid="" className="grid grid-cols-1 gap-3 sm:grid-cols-[1.2fr_1fr_1fr]">
                <div>
                  <label className="mb-1 block text-[0.8rem] font-semibold text-view-text">
                    SKU / Product Code
                  </label>
                  <input
                    className="crm-saas-input box-border w-full rounded-xl border border-solid border-view-border bg-view-surface px-3 py-2 text-[0.85rem] tabular-nums text-view-text"
                    type="text"
                    placeholder="e.g. SWAN-ROT-01"
                    value={formData.sku}
                    onChange={(e) => setFormData(prev => ({ ...prev, sku: e.target.value }))}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[0.8rem] font-semibold text-view-text">
                    Category
                  </label>
                  <input
                    className="crm-saas-input box-border w-full rounded-xl border border-solid border-view-border bg-view-surface px-3 py-2 text-[0.85rem] text-view-text"
                    type="text"
                    list="product-categories-list"
                    placeholder="e.g. Implement"
                    value={formData.category}
                    onChange={(e) => setFormData(prev => ({ ...prev, category: e.target.value }))}
                  />
                  <datalist id="product-categories-list">
                    {DEFAULT_CATEGORIES.map(c => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="mb-1 block text-[0.8rem] font-semibold text-view-text">
                    Sub-Category
                  </label>
                  <input
                    className="crm-saas-input box-border w-full rounded-xl border border-solid border-view-border bg-view-surface px-3 py-2 text-[0.85rem] text-view-text"
                    type="text"
                    placeholder="e.g. Rotary Tiller"
                    value={formData.subCategory}
                    onChange={(e) => setFormData(prev => ({ ...prev, subCategory: e.target.value }))}
                  />
                </div>
              </div>

              {/* Price, GST, and UOM (3 cols) */}
              <div data-form-grid="" className="grid grid-cols-1 gap-3 sm:grid-cols-[1.2fr_1fr_1fr]">
                <div>
                  <label className="mb-1 block text-[0.8rem] font-semibold text-view-text">
                    Base Price (₹)
                  </label>
                  <input
                    className="crm-saas-input box-border w-full rounded-xl border border-solid border-view-border bg-view-surface px-3 py-2 text-[0.85rem] tabular-nums text-view-text"
                    type="number"
                    min="0"
                    step="any"
                    placeholder="0.00"
                    value={formData.price}
                    onChange={(e) => setFormData(prev => ({ ...prev, price: e.target.value }))}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[0.8rem] font-semibold text-view-text">
                    GST %
                  </label>
                  <select
                    className="crm-saas-input box-border w-full rounded-xl border border-solid border-view-border bg-view-surface px-3 py-2 text-[0.85rem] tabular-nums text-view-text"
                    value={formData.taxRate}
                    onChange={(e) => setFormData(prev => ({ ...prev, taxRate: e.target.value }))}
                  >
                    {TAX_SLABS.map(tax => (
                      <option key={tax} value={tax}>{tax}%</option>
                    ))}
                  </select>
                </div>

                <div>
                  <div data-panel-toolbar="" className="mb-1 flex items-center justify-between">
                    <label className="text-[0.8rem] font-semibold text-view-text">
                      Unit (UOM)
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowAddUom((v) => !v)}
                      className="cursor-pointer border-0 bg-transparent p-0 text-[0.72rem] font-bold text-[var(--spc-view-info)] hover:underline"
                    >
                      {showAddUom ? 'Close' : '+ Add UOM'}
                    </button>
                  </div>
                  <select
                    className="crm-saas-input box-border w-full rounded-xl border border-solid border-view-border bg-view-surface px-3 py-2 text-[0.85rem] text-view-text"
                    value={formData.uom}
                    onChange={(e) => setFormData(prev => ({ ...prev, uom: e.target.value }))}
                  >
                    {availableUomOptions.map(u => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                  {showAddUom && (
                    <div className="mt-1.5 flex gap-1.5">
                      <input
                        className="crm-saas-input box-border flex-1 rounded-xl border border-solid border-[var(--spc-view-info-border)] bg-view-raised px-2.5 py-1.5 text-[0.8rem] text-view-text"
                        type="text"
                        placeholder="Custom UOM (e.g. Users/Mo, Drum)"
                        value={newUomInput}
                        onChange={(e) => setNewUomInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCustomUom();
                          }
                        }}
                      />
                      <button
                        className="crm-saas-btn-primary cursor-pointer rounded-xl border-0 bg-[var(--spc-view-action)] px-3 py-1.5 text-[0.78rem] font-bold text-white hover:bg-[var(--spc-view-action-hover)]"
                        type="button"
                        onClick={handleAddCustomUom}
                      >
                        Add
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* HSN Code & Stock Qty */}
              <div data-form-grid="" className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[0.8rem] font-semibold text-view-text">
                    HSN / SAC Code
                  </label>
                  <input
                    className="crm-saas-input box-border w-full rounded-xl border border-solid border-view-border bg-view-surface px-3 py-2 text-[0.85rem] font-mono tabular-nums text-view-text"
                    type="text"
                    placeholder="e.g. 8432 or 843290"
                    value={formData.hsnCode}
                    onChange={(e) => setFormData(prev => ({ ...prev, hsnCode: e.target.value }))}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[0.8rem] font-semibold text-view-text">
                    Stock / Inventory Qty
                  </label>
                  <input
                    className="crm-saas-input box-border w-full rounded-xl border border-solid border-view-border bg-view-surface px-3 py-2 text-[0.85rem] tabular-nums text-view-text"
                    type="number"
                    min="0"
                    placeholder="0"
                    value={formData.stockQuantity}
                    onChange={(e) => setFormData(prev => ({ ...prev, stockQuantity: e.target.value }))}
                  />
                </div>
              </div>

              {/* Coverage & Warranty Specification */}
              <div className="flex flex-col gap-3 rounded-xl border border-solid border-view-border bg-view-raised px-4 py-3.5">
                <div data-panel-toolbar="" className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[0.825rem] font-bold text-view-text">
                    <ShieldCheck size={16} className="shrink-0 text-[var(--spc-view-info)]" />
                    Coverage & Warranty
                  </div>
                  <span className="text-[0.72rem] text-view-muted">Warranty / Guarantee policies</span>
                </div>

                <div data-form-grid="" className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {/* Coverage Type */}
                  <div>
                    <label className="mb-1 block text-[0.8rem] font-semibold text-view-text">
                      Coverage Type
                    </label>
                    <select
                      className="crm-saas-input box-border w-full rounded-xl border border-solid border-view-border bg-view-surface px-3 py-2 text-[0.85rem] text-view-text"
                      value={formData.coverageType}
                      onChange={(e) => setFormData(prev => ({ ...prev, coverageType: e.target.value }))}
                    >
                      {COVERAGE_TYPE_OPTIONS.map(opt => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                  </div>

                  {/* Coverage Period & Duration */}
                  <div>
                    <div data-panel-toolbar="" className="mb-1 flex flex-wrap items-center justify-between gap-1">
                      <label className="text-[0.8rem] font-semibold text-view-text">
                        Coverage Period &amp; Duration
                      </label>
                      {/* Duration Selector Toggle (Days / Months / Years) */}
                      <div
                        className="crm-saas-pill-track inline-flex gap-0.5 rounded-md border border-solid border-view-border bg-view-surface p-0.5"
                        title="Coverage Duration"
                      >
                        {COVERAGE_UNIT_OPTIONS.map(unit => {
                          const isActive = (formData.coveragePeriodUnit || 'Months') === unit;
                          return (
                            <button
                              key={unit}
                              type="button"
                              onClick={() => {
                                setFormData(prev => ({
                                  ...prev,
                                  coveragePeriodUnit: unit,
                                  coveragePeriod: unit === 'Days' && (Number(prev.coveragePeriod) > 365 || Number(prev.coveragePeriod) === 12) ? 10 : prev.coveragePeriod
                                }));
                              }}
                              className={`cursor-pointer rounded border-0 px-2 py-0.5 text-[0.72rem] transition-all ${
                                isActive
                                  ? unit === 'Days'
                                    ? 'bg-[var(--spc-view-warning-bg)] font-bold text-[var(--spc-view-warning)] shadow-sm'
                                    : 'bg-[var(--spc-view-info-bg)] font-bold text-[var(--spc-view-info)] shadow-sm'
                                  : 'bg-transparent font-medium text-view-muted hover:text-view-text'
                              }`}
                            >
                              {unit}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="relative">
                      <input
                        className="crm-saas-input box-border w-full rounded-xl border border-solid border-view-border bg-view-surface px-3 py-2 text-[0.85rem] tabular-nums text-view-text"
                        type="number"
                        min="0"
                        placeholder={formData.coveragePeriodUnit === 'Days' ? 'e.g. 7, 10, 15, 45, 100' : 'e.g. 12'}
                        value={formData.coveragePeriod}
                        onChange={(e) => setFormData(prev => ({ ...prev, coveragePeriod: e.target.value }))}
                      />
                    </div>
                  </div>
                </div>

                {/* Quick Selection Buttons for Coverage Period (Dynamic by Days / Months / Years) */}
                <div>
                  <div className="mb-1.5 text-[0.725rem] font-medium text-view-muted">
                    Quick Select {formData.coveragePeriodUnit || 'Months'} (Click to apply):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(COVERAGE_PERIOD_PRESETS_BY_UNIT[formData.coveragePeriodUnit || 'Months'] || COVERAGE_PERIOD_PRESETS_BY_UNIT.Months).map(preset => {
                      const isSelected = Number(formData.coveragePeriod) === preset.value;
                      const isDays = (formData.coveragePeriodUnit || 'Months') === 'Days';
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => setFormData(prev => ({ ...prev, coveragePeriod: preset.value }))}
                          className={`cursor-pointer rounded-md border border-solid px-2 py-0.5 text-[0.74rem] tabular-nums transition-all ${
                            isSelected
                              ? isDays
                                ? 'border-amber-600 bg-amber-600 font-bold text-white'
                                : 'border-accent bg-accent font-bold text-white'
                              : 'border-view-border bg-view-surface font-medium text-view-text hover:bg-view-raised'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Coverage Terms */}
                <div>
                  <label className="mb-1 block text-[0.8rem] font-semibold text-view-text">
                    Coverage Terms
                  </label>
                  <input
                    className="crm-saas-input box-border w-full rounded-xl border border-solid border-view-border bg-view-surface px-3 py-2 text-[0.85rem] text-view-text"
                    type="text"
                    placeholder="e.g. Manufacturing Defects Only"
                    value={formData.coverageTerms}
                    onChange={(e) => setFormData(prev => ({ ...prev, coverageTerms: e.target.value }))}
                  />
                </div>
              </div>

              {/* Description */}
              <div>
                <label className="mb-1 block text-[0.8rem] font-semibold text-view-text">
                  Specifications / Description
                </label>
                <textarea
                  className="crm-saas-input box-border w-full rounded-xl border border-solid border-view-border bg-view-surface px-3 py-2 font-[inherit] text-[0.85rem] text-view-text"
                  rows={2}
                  placeholder="Key features, specifications, compatibility..."
                  value={formData.description}
                  onChange={(e) => setFormData(prev => ({ ...prev, description: e.target.value }))}
                />
              </div>

              {/* Active Toggle */}
              <div
                data-panel-toolbar=""
                className="flex items-center justify-between rounded-lg border border-solid border-view-border bg-view-raised p-3"
              >
                <div>
                  <div className="text-[0.825rem] font-semibold text-view-text">Active Status</div>
                  <div className="text-[0.725rem] text-view-muted">Inactive products won&apos;t appear in order booking queues.</div>
                </div>
                <input
                  type="checkbox"
                  checked={formData.isActive}
                  onChange={(e) => setFormData(prev => ({ ...prev, isActive: e.target.checked }))}
                  className="h-[18px] w-[18px] cursor-pointer border border-solid border-view-border accent-accent"
                />
              </div>

              {/* Footer Buttons */}
              <div className="mt-2 flex justify-end gap-3 border-0 border-t border-solid border-view-border pt-3">
                <button
                  type="button"
                  onClick={() => setShowAddEditModal(false)}
                  className="crm-saas-btn-secondary cursor-pointer rounded-lg border border-solid border-view-border bg-view-surface px-4.5 py-2 text-[0.825rem] font-semibold text-view-muted transition-colors hover:bg-view-raised hover:text-view-text"
                >
                  Cancel
                </button>
                <button
                  className="crm-saas-btn-primary cursor-pointer rounded-xl border-0 bg-[var(--spc-view-action)] px-5.5 py-2 text-[0.825rem] font-semibold text-white shadow-sm transition-all hover:bg-[var(--spc-view-action-hover)] disabled:cursor-not-allowed disabled:opacity-70"
                  type="submit"
                  disabled={savingProduct}
                >
                  {savingProduct ? 'Saving...' : editingProduct ? 'Update Product' : 'Create Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- CSV IMPORT MODAL --- */}
      {showImportModal && (
        <div className="crm-saas-modal-backdrop z-[10000] p-4 sm:p-6">
          <div
            data-panel-dialog=""
            className={`crm-saas-modal flex max-h-[92vh] w-full flex-col overflow-hidden rounded-2xl border border-solid border-view-border bg-view-surface text-view-text shadow-2xl transition-[max-width] duration-200 ${
              parsedItems.length > 0 ? 'max-w-[920px]' : 'max-w-[640px]'
            }`}
          >
            {/* Modal Header */}
            <div
              data-panel-toolbar=""
              className="flex items-center justify-between border-0 border-b border-solid border-view-border bg-view-raised px-6 py-5"
            >
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet size={22} className="shrink-0 text-[var(--spc-view-info)]" />
                <div>
                  <h3 className="m-0 text-[1.05rem] font-bold text-view-text">
                    {parsedItems.length > 0
                      ? `Pre-Import Product Preview (${parsedItems.length} Records)`
                      : 'Bulk Import Products (CSV / Excel)'}
                  </h3>
                  <p className="m-0 mt-0.5 text-xs text-view-muted">
                    {parsedItems.length > 0
                      ? `Review parsed items below before confirming upload for ${effectiveCompany}`
                      : `Upload or paste formatted product CSV or Excel (.xlsx) for ${effectiveCompany}`}
                  </p>
                </div>
              </div>
              <button
                onClick={handleCloseImportModal}
                className="flex cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent p-1 text-view-muted transition-colors hover:bg-view-surface hover:text-view-text"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Content Scrollable */}
            <div className="flex flex-col gap-4 overflow-y-auto px-6 py-5">
              {/* STEP 1: UPLOAD / PASTE FORM (When no products are parsed yet) */}
              {parsedItems.length === 0 && (
                <>
                  {/* Sample Template Download Card */}
                  <div
                    data-panel-toolbar=""
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-solid border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)] px-4 py-3.5"
                  >
                    <div className="flex items-center gap-2.5">
                      <Info size={20} className="shrink-0 text-[var(--spc-view-info)]" />
                      <div>
                        <div className="text-[0.825rem] font-semibold text-view-text">
                          Need the Sample Product Template?
                        </div>
                        <div className="text-[0.735rem] text-[var(--spc-view-info)]">
                          Download pre-formatted sample Excel or CSV with required columns
                        </div>
                      </div>
                    </div>

                    {/* Direct 1-Click Sample Template Buttons */}
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={handleDownloadSampleExcel}
                        className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-solid border-[var(--spc-view-success-border)] bg-[var(--spc-view-success-bg)] px-3.5 py-2 text-[0.8rem] font-bold text-[var(--spc-view-success)] shadow-xs transition-opacity hover:opacity-85"
                        title="Download sample Excel template with built-in Dropdown menus"
                      >
                        <FileSpreadsheet size={16} className="shrink-0 text-[var(--spc-view-success)]" />
                        <span>Download Sample Excel (.xlsx) [With Dropdowns]</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleDownloadSampleCsv}
                        className="crm-saas-btn-secondary inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-solid border-view-border bg-view-surface px-3.5 py-2 text-[0.785rem] font-semibold text-view-muted shadow-xs transition-colors hover:bg-view-raised hover:text-view-text"
                        title="Download sample CSV template"
                      >
                        <FileText size={15} className="shrink-0 text-view-muted" />
                        <span>Download CSV (.csv)</span>
                      </button>
                    </div>
                  </div>

                  {/* Dual Fallback Dropdowns: Branch & Category */}
                  <div data-form-grid="" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[0.8rem] font-semibold text-view-text">
                        Default Branch for Imported Products
                      </label>
                      <UniversalBranchSelect
                        mode="filter"
                        valueField="name"
                        value={importBranch}
                        onChange={(val) => setImportBranch(val)}
                        branches={branches}
                        allValue="All Branches"
                        allLabel="All Branches (Universal)"
                        title="DEFAULT IMPORT BRANCH"
                        portalZIndex={110050}
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-[0.8rem] font-semibold text-view-text">
                        Default Category for Imported Products
                      </label>
                      <select
                        className="crm-saas-input box-border w-full rounded-xl border border-solid border-view-border bg-view-surface px-3 py-2 text-[0.825rem] text-view-text"
                        value={importCategory}
                        onChange={(e) => setImportCategory(e.target.value)}
                      >
                        {DEFAULT_CATEGORIES.map(cat => (
                          <option key={cat} value={cat}>📁 {cat}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <span className="-mt-1.5 block text-[0.72rem] text-view-muted">
                    Applied automatically as defaults if a product row does not specify branch or category.
                  </span>

                  {/* Import Mode Tabs */}
                  <div>
                    <div className="flex gap-2 border-0 border-b border-solid border-view-border pb-2">
                      <button
                        type="button"
                        onClick={() => setImportMode('file')}
                        className={`flex cursor-pointer items-center gap-1.5 rounded-md border-0 px-3.5 py-1.5 text-[0.8rem] transition-colors ${
                          importMode === 'file'
                            ? 'bg-[var(--spc-view-info-bg)] font-bold text-[var(--spc-view-info)]'
                            : 'bg-transparent font-medium text-view-muted hover:bg-view-raised hover:text-view-text'
                        }`}
                      >
                        <Upload size={14} />
                        <span>Upload File (Excel / CSV)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setImportMode('text')}
                        className={`flex cursor-pointer items-center gap-1.5 rounded-md border-0 px-3.5 py-1.5 text-[0.8rem] transition-colors ${
                          importMode === 'text'
                            ? 'bg-[var(--spc-view-info-bg)] font-bold text-[var(--spc-view-info)]'
                            : 'bg-transparent font-medium text-view-muted hover:bg-view-raised hover:text-view-text'
                        }`}
                      >
                        <FileText size={14} />
                        <span>Paste Raw CSV</span>
                      </button>
                    </div>
                  </div>

                  {/* Mode 1: File Upload (Excel or CSV) */}
                  {importMode === 'file' && (
                    <div>
                      <input
                        type="file"
                        ref={fileInputRef}
                        accept=".csv,.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                        onChange={handleFileChange}
                        className="hidden border-0"
                      />

                      <div
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                        onDrop={handleDrop}
                        onClick={() => fileInputRef.current?.click()}
                        className={`cursor-pointer rounded-xl border-2 border-dashed px-6 py-8 text-center transition-all ${
                          isDragging
                            ? 'border-accent bg-[var(--spc-view-info-bg)]'
                            : 'border-line-strong bg-view-raised hover:border-accent/60'
                        }`}
                      >
                        <FileUp
                          size={38}
                          className={`mx-auto mb-2.5 block ${
                            isDragging ? 'text-[var(--spc-view-info)]' : 'text-view-muted'
                          }`}
                        />
                        <div className="mb-1 text-sm font-semibold text-view-text">
                          Click to Choose File or Drag & Drop
                        </div>
                        <div className="mb-3.5 text-xs text-view-muted">
                          Supports Excel (.xlsx, .xls) and CSV (.csv) files
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            fileInputRef.current?.click();
                          }}
                          className="crm-saas-btn-secondary cursor-pointer rounded-lg border border-solid border-view-border bg-view-surface px-5 py-2 text-[0.8rem] font-semibold text-view-text shadow-xs transition-colors hover:bg-view-raised"
                        >
                          Choose Excel / CSV File
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Mode 2: Raw CSV Text */}
                  {importMode === 'text' && (
                    <div>
                      <div data-panel-toolbar="" className="mb-1 flex items-center justify-between">
                        <label className="text-[0.8rem] font-semibold text-view-text">
                          Paste CSV Data (Include Header)
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setImportText(`Name,SKU,Branch,Category,Sub-Category,Price,Tax Rate %,HSN Code,Stock Qty,Min Order Qty,UOM,Description\nRotavator – Super Series,SWAN-ROTA-01,All Branches,Implement,Rotary Tiller,115000,18,8432,15,1,Units,Heavy duty super series rotavator\nLaser Land Leveller,SWAN-LLL-02,NSMLR,Land Leveller,Dual Slope,325000,18,8432,8,1,Units,Dual slope transmitter receiver system\nGenuine Blade 28T,SWAN-BLD-28,All Branches,Spare Part,Rotary Blades,650,18,843290,200,10,Pcs,High carbon boron steel blades`);
                          }}
                          className="cursor-pointer border-0 bg-transparent text-xs font-semibold text-[var(--spc-view-info)] hover:underline"
                        >
                          Paste Sample Template
                        </button>
                      </div>
                      <textarea
                        className="crm-saas-input box-border w-full rounded-xl border border-solid border-view-border bg-view-surface p-2.5 font-mono text-[0.8rem] text-view-text"
                        rows={6}
                        placeholder="Name,SKU,Branch,Category,Sub-Category,Price,Tax Rate %,HSN Code,Stock Qty,Min Order Qty,UOM,Description&#10;Rotavator,SWAN-01,All Branches,Implement,Rotary Tiller,85000,18,8432,10,1,Units,Sample item"
                        value={importText}
                        onChange={(e) => setImportText(e.target.value)}
                      />
                      <div className="mt-2 flex justify-end">
                        <button
                          className="crm-saas-btn-primary inline-flex cursor-pointer items-center gap-1.5 rounded-xl border-0 bg-[var(--spc-view-action)] px-4 py-1.5 text-[0.785rem] font-semibold text-white transition-all hover:bg-[var(--spc-view-action-hover)]"
                          type="button"
                          onClick={handleParseRawText}
                        >
                          <Eye size={14} />
                          <span>Preview &amp; Validate Products</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* STEP 2: PREVIEW TABLE & CONFIRM UPLOAD (When products are parsed) */}
              {parsedItems.length > 0 && (
                <div className="flex flex-col gap-3.5">
                  {/* Top Bar: Source file name & filter pills */}
                  <div
                    data-panel-toolbar=""
                    className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-solid border-view-border bg-view-raised px-3.5 py-2.5"
                  >
                    <div className="flex flex-wrap items-center gap-2.5">
                      <div className="flex items-center gap-1.5 text-[0.825rem] font-semibold text-view-text">
                        <FileSpreadsheet size={16} className="shrink-0 text-[var(--spc-view-success)]" />
                        <span>{importFile ? importFile.name : 'Pasted CSV Data'}</span>
                        {importFile && (
                          <span className="text-[0.72rem] font-normal tabular-nums text-view-muted">
                            ({(importFile.size / 1024).toFixed(1)} KB)
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewFilter('ALL')}
                          className={`cursor-pointer rounded-md border border-solid px-2.5 py-1 text-[0.735rem] font-semibold tabular-nums transition-colors ${
                            previewFilter === 'ALL'
                              ? 'border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)]'
                              : 'border-view-border bg-view-surface text-view-muted hover:text-view-text'
                          }`}
                        >
                          All ({parsedItems.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewFilter('VALID')}
                          className={`cursor-pointer rounded-md border border-solid px-2.5 py-1 text-[0.735rem] font-semibold tabular-nums transition-colors ${
                            previewFilter === 'VALID'
                              ? 'border-[var(--spc-view-success-border)] bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)]'
                              : 'border-view-border bg-view-surface text-view-muted hover:text-view-text'
                          }`}
                        >
                          ✓ Ready ({previewValidCount})
                        </button>
                        {previewIssuesCount > 0 && (
                          <button
                            type="button"
                            onClick={() => setPreviewFilter('ISSUES')}
                            className={`cursor-pointer rounded-md border border-solid px-2.5 py-1 text-[0.735rem] font-semibold tabular-nums transition-colors ${
                              previewFilter === 'ISSUES'
                                ? 'border-[var(--spc-view-danger-border)] bg-[var(--spc-view-danger-bg)] text-[var(--spc-view-danger)]'
                                : 'border-[var(--spc-view-danger-border)] bg-view-surface text-[var(--spc-view-danger)]'
                            }`}
                          >
                            ⚠️ Issues ({previewIssuesCount})
                          </button>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setParsedItems([]);
                        setImportFile(null);
                        setImportResult(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="crm-saas-btn-secondary cursor-pointer rounded-md border border-solid border-view-border bg-view-surface px-3 py-1.5 text-xs font-semibold text-view-muted transition-colors hover:bg-view-raised hover:text-view-text"
                    >
                      Change File
                    </button>
                  </div>

                  {/* Quick Search in Preview */}
                  <div className="relative">
                    <Search
                      size={14}
                      className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-view-muted"
                    />
                    <input
                      className="crm-saas-input box-border w-full rounded-xl border border-solid border-view-border bg-view-surface px-8 py-1.5 text-[0.8rem] text-view-text"
                      type="text"
                      placeholder="Search preview by name, SKU, branch, or category..."
                      value={previewSearch}
                      onChange={(e) => setPreviewSearch(e.target.value)}
                    />
                    {previewSearch && (
                      <X
                        size={14}
                        onClick={() => setPreviewSearch('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer text-view-muted hover:text-view-text"
                      />
                    )}
                  </div>

                  {/* Interactive Preview Table with Frozen Sticky Header */}
                  <SettingsGrid
                    id="product_preview"
                    widths={{ seq: 64, product: 210, sku: 125, category: 138, sub: 140, coverage: 130, branch: 150, price: 110, tax: 85, stock: 90, status: 165 }}
                    rows={displayedPreviewRows}
                    filters={[previewFilter, previewSearch]}
                  >
                    {(grid, mapRows) => (
                      <table
                        data-column-resize-managed="true"
                        className="w-full table-fixed border-collapse text-left text-[0.785rem]"
                        style={{ minWidth: grid.minWidth }}
                      >
                        <thead className="sticky top-0 z-10 bg-view-raised">
                          <tr className="border-0 border-b border-solid border-view-border bg-view-raised text-view-muted">
                            <th className="sticky top-0 border-0 border-b border-solid border-view-border bg-view-raised px-3 py-2" style={grid.column('seq')}>#{grid.handle('seq')}</th>
                            <th className="sticky top-0 border-0 border-b border-solid border-view-border bg-view-raised px-3 py-2" style={grid.column('product')}>Product Name{grid.handle('product')}</th>
                            <th className="sticky top-0 border-0 border-b border-solid border-view-border bg-view-raised px-3 py-2" style={grid.column('sku')}>SKU{grid.handle('sku')}</th>
                            <th className="sticky top-0 border-0 border-b border-solid border-view-border bg-view-raised px-3 py-2" style={grid.column('category')}>Category{grid.handle('category')}</th>
                            <th className="sticky top-0 border-0 border-b border-solid border-view-border bg-view-raised px-3 py-2" style={grid.column('sub')}>Sub-Category{grid.handle('sub')}</th>
                            <th className="sticky top-0 border-0 border-b border-solid border-view-border bg-view-raised px-3 py-2" style={grid.column('coverage')}>Coverage{grid.handle('coverage')}</th>
                            <th className="sticky top-0 border-0 border-b border-solid border-view-border bg-view-raised px-3 py-2" style={grid.column('branch')}>Branch{grid.handle('branch')}</th>
                            <th className="sticky top-0 border-0 border-b border-solid border-view-border bg-view-raised px-3 py-2 text-right" style={grid.column('price')}>Price (₹){grid.handle('price')}</th>
                            <th className="sticky top-0 border-0 border-b border-solid border-view-border bg-view-raised px-3 py-2 text-right" style={grid.column('tax')}>Tax %{grid.handle('tax')}</th>
                            <th className="sticky top-0 border-0 border-b border-solid border-view-border bg-view-raised px-3 py-2 text-right" style={grid.column('stock')}>Stock{grid.handle('stock')}</th>
                            <th className="sticky top-0 border-0 border-b border-solid border-view-border bg-view-raised px-3 py-2" style={grid.column('status')}>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {displayedPreviewRows.length === 0 ? (
                            <tr>
                              <td colSpan={11} className="p-8 text-center text-view-muted">
                                No products match the filter or search query.
                              </td>
                            </tr>
                          ) : (
                            mapRows((r, i) => (
                              <tr
                                key={r._id || i}
                                className={`transition-colors ${
                                  r._isValid
                                    ? 'bg-transparent hover:bg-[var(--spc-view-info-bg)]/50'
                                    : 'bg-[var(--spc-view-danger-bg)]'
                                }`}
                              >
                                <td className="border-0 border-b border-solid border-view-border px-3 py-2 tabular-nums text-view-muted">{r._rowNum}</td>
                                <td className="border-0 border-b border-solid border-view-border px-3 py-2 font-semibold text-view-text">
                                  {r.name || <span className="italic text-[var(--spc-view-danger)]">Missing Name</span>}
                                </td>
                                <td className="border-0 border-b border-solid border-view-border px-3 py-2 font-mono tabular-nums text-view-text">{r.sku || '-'}</td>
                                <td className="border-0 border-b border-solid border-view-border px-3 py-2 text-view-muted">{r.category || '-'}</td>
                                <td className="border-0 border-b border-solid border-view-border px-3 py-2 text-view-muted">{r.sub_category || '-'}</td>
                                <td className="border-0 border-b border-solid border-view-border px-3 py-2 text-view-muted">
                                  <span className="inline-block rounded bg-view-raised px-1.5 py-0.5 text-[0.72rem] tabular-nums text-view-text">
                                    {r.coverage_type || 'Warranty'}{r.coverage_period ? ` (${formatCoveragePeriodDisplay(r.coverage_period, r.coverage_period_unit)})` : ''}
                                  </span>
                                </td>
                                <td
                                  className="border-0 border-b border-solid border-view-border px-3 py-2 text-view-muted whitespace-nowrap font-mono font-semibold"
                                  title={r.branch_name && r.branch_name !== 'All Branches' ? (formatBranchTooltip(r.branch_name, branches) || undefined) : undefined}
                                >
                                  {r.branch_name ? (r.branch_name === 'All Branches' ? 'All Branches' : (formatBranchStandard(r.branch_name, branches) || r.branch_name)) : '-'}
                                </td>
                                <td className="border-0 border-b border-solid border-view-border px-3 py-2 text-right font-semibold tabular-nums text-view-text">
                                  ₹{Number(r.price || 0).toLocaleString('en-IN')}
                                </td>
                                <td className="border-0 border-b border-solid border-view-border px-3 py-2 text-right tabular-nums text-view-muted">{r.tax_rate}%</td>
                                <td className="border-0 border-b border-solid border-view-border px-3 py-2 text-right tabular-nums text-view-muted">{r.stock_quantity}</td>
                                <td className="border-0 border-b border-solid border-view-border px-3 py-2">
                                  {r._isValid ? (
                                    <span className="inline-flex items-center gap-1 rounded bg-[var(--spc-view-success-bg)] px-2 py-0.5 text-[0.72rem] font-bold text-[var(--spc-view-success)]">
                                      <Check size={12} /> Ready
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 rounded bg-[var(--spc-view-danger-bg)] px-2 py-0.5 text-[0.72rem] font-bold text-[var(--spc-view-danger)]">
                                      <AlertCircle size={12} /> Issue
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    )}
                  </SettingsGrid>
                </div>
              )}

              {/* Status Message */}
              {importResult && (
                <div
                  className={`flex items-center gap-2 rounded-lg border border-solid px-3.5 py-2.5 text-[0.825rem] ${
                    importResult.success
                      ? 'border-[var(--spc-view-success-border)] bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)]'
                      : 'border-[var(--spc-view-danger-border)] bg-[var(--spc-view-danger-bg)] text-[var(--spc-view-danger)]'
                  }`}
                >
                  {importResult.success ? <CheckCircle2 size={16} className="shrink-0" /> : <AlertCircle size={16} className="shrink-0" />}
                  <span>{importResult.success ? `Successfully imported ${importResult.count} products!` : importResult.error}</span>
                </div>
              )}

              {/* Actions Footer */}
              <div
                data-panel-toolbar=""
                className="flex flex-wrap items-center justify-between gap-3 border-0 border-t border-solid border-view-border pt-2.5"
              >
                <div className="text-xs tabular-nums text-view-muted">
                  {parsedItems.length > 0 && (
                    <span>
                      Showing <strong>{displayedPreviewRows.length}</strong> of <strong>{parsedItems.length}</strong> records (<strong>{previewValidCount}</strong> valid ready to import)
                    </span>
                  )}
                </div>

                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={handleCloseImportModal}
                    className="crm-saas-btn-secondary cursor-pointer rounded-lg border border-solid border-view-border bg-view-surface px-4 py-2 text-[0.825rem] font-semibold text-view-muted transition-colors hover:bg-view-raised hover:text-view-text"
                  >
                    Cancel
                  </button>

                  {parsedItems.length > 0 ? (
                    <button
                      type="button"
                      disabled={importing || previewValidCount === 0}
                      onClick={handleConfirmImport}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-emerald-600 px-5 py-2 text-[0.825rem] font-bold tabular-nums text-white shadow-sm shadow-emerald-600/30 transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {importing ? (
                        <>
                          <Loader2 size={15} className="animate-spin" />
                          <span>Importing {previewValidCount} Products...</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle size={15} />
                          <span>Confirm &amp; Upload All ({previewValidCount} Products)</span>
                        </>
                      )}
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- BULK DELETE CONFIRM MODAL --- */}
      {showBulkDeleteConfirm && (
        <div className="crm-saas-modal-backdrop z-[10000] p-4 sm:p-6">
          <div
            data-panel-dialog=""
            className="crm-saas-modal w-full max-w-[440px] rounded-2xl border border-solid border-view-border bg-view-surface p-6 text-view-text shadow-2xl"
          >
            <div className="mb-3 flex items-center gap-2.5">
              <div className="flex shrink-0 items-center justify-center rounded-lg bg-[var(--spc-view-danger-bg)] p-2 text-[var(--spc-view-danger)]">
                <Trash2 size={20} />
              </div>
              <h3 className="m-0 text-[1.1rem] font-bold tabular-nums text-[var(--spc-view-danger)]">
                Delete {selectedProductIds.length} Products?
              </h3>
            </div>
            <p className="m-0 mb-5 text-[0.85rem] leading-relaxed text-view-muted">
              Are you sure you want to delete these <strong className="tabular-nums">{selectedProductIds.length}</strong> selected products from {effectiveCompany}&apos;s catalog? This action will remove them from future order punch selection.
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowBulkDeleteConfirm(false)}
                className="crm-saas-btn-secondary cursor-pointer rounded-lg border border-solid border-view-border bg-view-surface px-4 py-2 text-[0.825rem] font-semibold text-view-muted transition-colors hover:bg-view-raised hover:text-view-text"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={handleConfirmBulkDelete}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-red-600 px-4.5 py-2 text-[0.825rem] font-semibold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {bulkDeleting ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <span>Yes, Delete All</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- DELETE CONFIRM MODAL --- */}
      {deletingProductId && (
        <div className="crm-saas-modal-backdrop z-[10000] p-4 sm:p-6">
          <div
            data-panel-dialog=""
            className="crm-saas-modal w-full max-w-[420px] rounded-2xl border border-solid border-view-border bg-view-surface p-6 text-view-text shadow-2xl"
          >
            <h3 className="m-0 mb-2 text-[1.1rem] font-bold text-[var(--spc-view-danger)]">Delete Product?</h3>
            <p className="m-0 mb-5 text-[0.85rem] leading-snug text-view-muted">
              Are you sure you want to remove this product from the catalog? This action will remove it from future order selection.
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setDeletingProductId(null)}
                className="crm-saas-btn-secondary cursor-pointer rounded-lg border border-solid border-view-border bg-view-surface px-4 py-2 text-[0.825rem] font-semibold text-view-muted transition-colors hover:bg-view-raised hover:text-view-text"
              >
                Cancel
              </button>
              <button
                onClick={() => handleDeleteProduct(deletingProductId)}
                className="cursor-pointer rounded-lg border-0 bg-red-600 px-4.5 py-2 text-[0.825rem] font-semibold text-white transition-colors hover:bg-red-700"
              >
                Yes, Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
