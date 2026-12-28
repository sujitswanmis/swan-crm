'use client';

import { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import { CRMTabs } from '@/components/common/CRMDesignSystem';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import MasterDataTable from '../MasterAdmin/MasterDataTable';
import styles from '../MasterAdmin/MasterSystem.module.css';
import { saasDateKey, saasInvoiceTotals, calculateSaasPrice, computeRenewalPeriodDates, resolveSaasInvoicePeriodAndDiscount, SAAS_CYCLE_MONTHS, SAAS_INTERNAL_KEYS, DEFAULT_SAAS_SELLER_PROFILE, normalizeSaasSellerProfile } from '@/lib/saasBilling';
import {
  ShieldCheck,
  DollarSign,
  Building,
  Users,
  Calendar,
  Save,
  RefreshCw,
  PlusCircle,
  Percent,
  CheckCircle2,
  AlertTriangle,
  Clock,
  ExternalLink,
  Award,
  X,
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  FileText,
  Printer,
  Sliders,
  Sparkles,
  Trash2,
  RotateCcw,
  Edit3,
  FolderClock,
  Share2,
  MessageCircle,
  CreditCard,
  Send,
  Search,
  Receipt,
  ArrowDownCircle,
  UserCheck,
  UserX,
  Activity,
  Workflow,
  Compass,
  LogIn,
  Key,
  User,
  Phone,
  Bell,
  BarChart3,
  Mail,
  ChevronDown,
  Copy,
  Link2
} from 'lucide-react';
import {
  getSaasMasterSnapshot,
  getProcessCatalog,
  getCycleDiscounts,
  updateProcessRate,
  updateCycleDiscount,
  getAllTenantsWithSubscriptions,
  extendTenantSubscription,
  updateTenantSeats,
  updateTenantCustomRate,
  createTenantWorkspace,
  updateTenantEntitlements,
  updateTenantSmtpLimit,
  getTenantTelephonyConfig,
  updateTenantTelephonyConfig,
  extendTenantSubscriptionTrial,
  recordPaymentAndGenerateInvoice,
  updateTenantValidityAndStatus,
  softDeleteTenantWorkspace,
  restoreTenantWorkspace,
  permanentDeleteTenantWorkspace,
  addNewProcessModule,
  processAddonSeatsAndInvoice,
  getTenantBillingHistory,
  getTenantActiveUsers,
  reduceTenantSeatsAndHoldUsers,
  getAllMasterInvoices,
  createRenewalProformaInvoice,
  cancelPendingSaasProforma,
  updateSaasSellerProfile,
  getMasterCashfreeDashboard,
  reverifyMasterCashfreeOrder
} from '@/app/actions/saasSubscription';
import {
  getPendingWorkspaceRequests,
  approveWorkspaceSignupRequest,
  rejectWorkspaceSignupRequest
} from '@/app/actions/saasSignup';
import PlanPricingCalculator from './PlanPricingCalculator';
import SaasPlanManager from './SaasPlanManager';
import SaasMasterBillingControl from './SaasMasterBillingControl';
import SaasMasterGrowthPanel from './SaasMasterGrowthPanel';

const TenantSubscriptionCenter = React.lazy(() => import('./TenantSubscriptionCenter'));

function SubscriptionReview({ tenant }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="crm-saas-card p-3" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">Subscription requests & branch limit · {tenant.name}</summary>
      {open && <React.Suspense fallback={<small>Loading subscription requests…</small>}>
        <TenantSubscriptionCenter master tenantId={tenant.id} />
      </React.Suspense>}
    </details>
  );
}

export function SaasDataTable({ id, children, paginate = true, ...options }) {
  // The invoice sheet is a printable document. Always include every line item.
  if (!paginate) return <div data-saas-table={id} className="overflow-x-auto">{children}</div>;
  return (
    <div data-saas-table={id}>
      <MasterDataTable id={'SaaS/' + id} storageKey={'saas-columns:' + id} {...options}>
        {children}
      </MasterDataTable>
    </div>
  );
}

export default function SuperAdminSaasPanel({ initialTab = 'pricing', activeSubTab, onSubTabChange }) {
  const router = useRouter();
  const [localTab, setActiveTab] = useState(initialTab || 'pricing');
  const activeTab = activeSubTab || localTab;
  const effectiveTab = (activeTab === 'modules' || activeTab === 'telephony') ? 'tenants' : activeTab;
  // Sidebar navigation can select a tab outside the visible part of the strip.
  useEffect(() => {
    const tab = document.getElementById(`saas-master-tab-${activeTab}`);
    const strip = tab?.parentElement;
    if (!strip || !strip.clientWidth) return;
    const bounds = strip.getBoundingClientRect();
    const item = tab.getBoundingClientRect();
    if (item.left < bounds.left || item.right > bounds.right) {
      strip.scrollLeft += item.left - bounds.left - (strip.clientWidth - item.width) / 2;
    }
  }, [activeTab]);

  const operationRequests = useRef(new Map());
  const operationBusy = useRef(new Set());
  const requestFor = (operation, details) => {
    const fingerprint = operation + ':' + JSON.stringify(details);
    if (!operationRequests.current.has(fingerprint)) {
      let key;
      try { key = sessionStorage.getItem('saas-request:' + fingerprint); } catch { /* Storage is optional. */ }
      key = key || crypto.randomUUID();
      operationRequests.current.set(fingerprint,key);
      try { sessionStorage.setItem('saas-request:' + fingerprint,key); } catch { /* The in-memory key still protects retries. */ }
    }
    return operationRequests.current.get(fingerprint);
  }; // 'pricing' | 'tenants'

  const handleTabSwitch = (tab) => {
    setActiveTab(tab);
    if (tab === 'modules' || tab === 'telephony') {
      setCockpitSubTab(tab);
      setWorkspaceMode('cockpit');
    }
    if (tab === 'billing' || tab === 'requests' || tab === 'trials') {
      loadMasterInvoices();
    }
    if (onSubTabChange) {
      onSubTabChange(tab);
    } else if (typeof window !== 'undefined') {
      window.history.pushState(null, '', `/saas-master/${tab}`);
    }
  };

  const [loading, setLoading] = useState(true);
  const [savingCode, setSavingCode] = useState(null);
  const [statusMessage, setStatusMessage] = useState(null);
  const [pricingView, setPricingView] = useTableViewPreference('SaaS/pricing');
  const [billingView, setBillingView] = useTableViewPreference('SaaS/billing');
  const [requestView, setRequestView] = useTableViewPreference('SaaS/requests');
  const [cashfreeView, setCashfreeView] = useTableViewPreference('SaaS/cashfree-orders');

  // Tenant 360° Cockpit State
  const [workspaceView, setWorkspaceMode] = useState('cockpit'); // 'cockpit' | 'directory'
  const [selectedCockpitTenantId, setSelectedCockpitTenantId] = useState(null);
  const [cockpitSubTabState, setCockpitSubTab] = useState(
    initialTab === 'modules' ? 'modules' : initialTab === 'telephony' ? 'telephony' : 'overview'
  );
  const [cockpitUsersMap, setCockpitUsersMap] = useState({});
  const [cockpitUsersLoading, setCockpitUsersLoading] = useState(false);
  const [cockpitUserSearch, setCockpitUserSearch] = useState('');
  const [cockpitInvoiceFilter, setCockpitInvoiceFilter] = useState('ALL');
  const [tenantPickerOpen, setTenantPickerOpen] = useState(false);
  const [tenantPickerQuery, setTenantPickerQuery] = useState('');
  const [tenantPickerStatus, setTenantPickerStatus] = useState('ALL');
  const [directorySearch, setDirectorySearch] = useState('');
  const [directoryStatusFilter, setDirectoryStatusFilter] = useState('ALL');
  const tenantPickerRef = useRef(null);

  useEffect(() => {
    const handleOutsideClick = (ev) => {
      if (tenantPickerRef.current && !tenantPickerRef.current.contains(ev.target)) {
        setTenantPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const workspaceMode = activeTab === 'modules' || activeTab === 'telephony' ? 'cockpit' : workspaceView;
  const activeCockpitTab = activeTab === 'modules'
    ? 'modules'
    : activeTab === 'telephony'
      ? 'telephony'
      : cockpitSubTabState;

  const loadCockpitUsers = async (tId, force = false) => {
    if (!tId || (!force && cockpitUsersMap[tId])) return;
    setCockpitUsersLoading(true);
    try {
      const res = await getTenantActiveUsers(tId);
      if (res?.success) {
        setCockpitUsersMap(prev => ({
          ...prev,
          [tId]: {
            active: res.activeUsers || [],
            held: res.heldUsers || []
          }
        }));
      }
    } catch (err) {
      console.warn('loadCockpitUsers error:', err);
    } finally {
      setCockpitUsersLoading(false);
    }
  };

  // Pricing & Discounts State
  const [catalog, setCatalog] = useState([]);
  const [cycles, setCycles] = useState([]);
  const [customRates, setCustomRates] = useState({});
  const [discountInputs, setDiscountInputs] = useState({});

  // Tenants State
  const [tenants, setTenants] = useState([]);
  const [extendingId, setExtendingId] = useState(null);
  const [seatModalTenant, setSeatModalTenant] = useState(null);
  const [newSeatValue, setNewSeatValue] = useState(5);
  const [seatBillingMode, setSeatBillingMode] = useState('SAME_EXPIRY'); // 'SAME_EXPIRY' | 'EXTEND_VALIDITY'
  const [seatExtendMonths, setSeatExtendMonths] = useState(12);
  const [seatDealPrice, setSeatDealPrice] = useState('');
  const [seatPaymentMode, setSeatPaymentMode] = useState('UPI');
  const [seatTransactionId, setSeatTransactionId] = useState('');
  const [seatGstType, setSeatGstType] = useState('IGST'); // 'IGST' | 'CGST_SGST'
  const [processingSeats, setProcessingSeats] = useState(false);

  // Telephony & Calling Seats Config Modal State
  const [telephonyModalTenant, setTelephonyModalTenant] = useState(null);
  const [telephonyLoading, setTelephonyLoading] = useState(false);
  const [telephonySaving, setTelephonySaving] = useState(false);
  const [telephonyMode, setTelephonyMode] = useState('managed'); // 'managed' | 'byoc'
  const [telephonyAuthId, setTelephonyAuthId] = useState('');
  const [telephonyAuthToken, setTelephonyAuthToken] = useState('');
  const [telephonyShowToken, setTelephonyShowToken] = useState(false);
  const [telephonyFromNumber, setTelephonyFromNumber] = useState('+918035340622');
  const [telephonySeatLimit, setTelephonySeatLimit] = useState(5);

  // Billing History Ledger Modal State
  const [historyModalTenant, setHistoryModalTenant] = useState(null);
  const [billingHistoryList, setBillingHistoryList] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Active Invoice View State (for Add-on or Ledger Invoices)
  const [activeInvoiceData, setActiveInvoiceData] = useState(null);
  const [invoiceGstMode, setInvoiceGstMode] = useState('IGST'); // 'IGST' | 'CGST_SGST' | 'NON_GST'

  // Seat Downgrade & Excess Employee Hold State
  const [tenantActiveUsers, setTenantActiveUsers] = useState([]);
  const [loadingTenantUsers, setLoadingTenantUsers] = useState(false);
  const [selectedHoldUserIds, setSelectedHoldUserIds] = useState([]);
  const [downgradeReason, setDowngradeReason] = useState('');
  const [processingDowngrade, setProcessingDowngrade] = useState(false);

  // Master Invoices Sub-Page State
  const [masterInvoices, setMasterInvoices] = useState([]);
  const [sellerProfile, setSellerProfile] = useState(DEFAULT_SAAS_SELLER_PROFILE);
  const [showSellerModal, setShowSellerModal] = useState(false);
  const [sellerDraft, setSellerDraft] = useState(DEFAULT_SAAS_SELLER_PROFILE);
  const [savingSeller, setSavingSeller] = useState(false);
  const [sellerError, setSellerError] = useState(null);
  const [loadingMasterInvoices, setLoadingMasterInvoices] = useState(false);
  const [invoiceSearchQuery, setInvoiceSearchQuery] = useState('');
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState('ALL');
  const [pendingReqFilter, setPendingReqFilter] = useState('ALL');
  const [trialAuditSearch, setTrialAuditSearch] = useState('');

  // Pending New Tenant Signup Requests (3-Day / 3-Seat Trial, Manual Approval)
  const [signupRequests, setSignupRequests] = useState([]);
  const [signupMigrationPending, setSignupMigrationPending] = useState(false);
  const [loadingSignups, setLoadingSignups] = useState(false);
  const [signupBusyId, setSignupBusyId] = useState(null);
  const [reviewingSignup, setReviewingSignup] = useState(null);
  const [approveDraft, setApproveDraft] = useState({ trialDays: 3, userSeats: 3, modules: [] });
  const [rejectDraftReason, setRejectDraftReason] = useState('');
  const [copiedSignupLink, setCopiedSignupLink] = useState(false);

  // Cashfree Payment Gateway & Webhook Setup Dashboard
  const [cfDashboard, setCfDashboard] = useState({ configStatus: null, orders: [], migrationPending: false });
  const [loadingCf, setLoadingCf] = useState(false);
  const [cfBusyOrderId, setCfBusyOrderId] = useState(null);
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState(false);
  const [showCfOrders, setShowCfOrders] = useState(false);

  // Create Client Tenant Modal State (Master Admin Exclusive)
  const [showCreateTenantModal, setShowCreateTenantModal] = useState(false);
  const [createStep, setCreateStep] = useState(1);
  const [newCompanyName, setNewCompanyName] = useState('');
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminMobile, setNewAdminMobile] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);
  const [createError, setCreateError] = useState(null);
  const [createSuccess, setCreateSuccess] = useState(null);
  const [createTrialDays, setCreateTrialDays] = useState(0);

  // Manage Modules Modal State
  const [modulesModalTenant, setModulesModalTenant] = useState(null);
  const [selectedModuleKeys, setSelectedModuleKeys] = useState(new Set());
  const [moduleSeatOverrides, setModuleSeatOverrides] = useState({});
  const [smtpLimitInput, setSmtpLimitInput] = useState(1);
  const [savingModules, setSavingModules] = useState(false);
  const [modulesModalError, setModulesModalError] = useState(null);

  // Free Trial Modal State
  const [trialModalTenant, setTrialModalTenant] = useState(null);
  const [trialDaysInput, setTrialDaysInput] = useState(7);
  const [customTrialInput, setCustomTrialInput] = useState('');
  const [grantingTrial, setGrantingTrial] = useState(false);

  // Invoice / Proforma Modal State
  const [invoiceTenant, setInvoiceTenant] = useState(null);
  const [invoiceType, setInvoiceType] = useState('proforma'); // 'proforma' | 'tax_invoice'
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState('UPI');
  const [payUtr, setPayUtr] = useState('');
  const [payMonths, setPayMonths] = useState(12);
  const [payDiscountPct, setPayDiscountPct] = useState(0);
  const [recordingPay, setRecordingPay] = useState(false);
  const [issuingProforma, setIssuingProforma] = useState(false);

  // Workspace Tabs & Lifecycle States
  const [workspaceSubTab, setWorkspaceSubTab] = useState('active'); // 'active' | 'draft' | 'deleted'
  const [deleteConfirmTenant, setDeleteConfirmTenant] = useState(null);
  const [permanentDeleteConfirmTenant, setPermanentDeleteConfirmTenant] = useState(null);
  const [deletingWorkspace, setDeletingWorkspace] = useState(false);

  // Custom Expiry Date Picker & Status Editor Modal State
  const [editValidityTenant, setEditValidityTenant] = useState(null);
  const [inputValidityDate, setInputValidityDate] = useState('');
  const [inputValidityStatus, setInputValidityStatus] = useState('ACTIVE');
  const [savingValidity, setSavingValidity] = useState(false);
  const [validityError, setValidityError] = useState(null);

  // Add New Module Modal State
  const [showAddModuleModal, setShowAddModuleModal] = useState(false);
  const [newModCode, setNewModCode] = useState('');
  const [newModName, setNewModName] = useState('');
  const [newModCategory, setNewModCategory] = useState('OPERATIONS');
  const [newModDesc, setNewModDesc] = useState('');
  const [newModRate, setNewModRate] = useState(99);
  const [addingModule, setAddingModule] = useState(false);
  const [addModuleError, setAddModuleError] = useState(null);

  // Impersonate Workspace User Modal State (Master Admin)
  const [impersonateTenant, setImpersonateTenant] = useState(null);
  const [impersonateUsers, setImpersonateUsers] = useState([]);
  const [loadingImpersonateUsers, setLoadingImpersonateUsers] = useState(false);
  const [impersonateSearch, setImpersonateSearch] = useState('');
  const [launchingUserId, setLaunchingUserId] = useState(null);

  const handleOpenImpersonateWorkspace = async (tenant) => {
    setImpersonateTenant(tenant);
    setImpersonateUsers([]);
    setImpersonateSearch('');
    setLoadingImpersonateUsers(true);
    try {
      const res = await getTenantActiveUsers(tenant.id);
      if (res.success) {
        const all = [...(res.activeUsers || []), ...(res.heldUsers || [])];
        setImpersonateUsers(all);
      } else {
        showNotification(res.error || 'Failed to load users for this workspace.', true);
      }
    } catch (err) {
      showNotification(err.message, true);
    } finally {
      setLoadingImpersonateUsers(false);
    }
  };

  const handleLaunchImpersonation = async (targetUser) => {
    if (!targetUser?.user_id) {
      showNotification('Target user ID is missing.', true);
      return;
    }
    setLaunchingUserId(targetUser.user_id);
    // Open blank tab synchronously so browser popup blockers allow navigation after async fetch
    const newTab = window.open('about:blank', '_blank');
    try {
      const res = await fetch('/api/admin/impersonate-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUserId: targetUser.user_id })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.launchUrl) {
        if (newTab && !newTab.closed) {
          try { newTab.close(); } catch {}
        }
        showNotification(data?.error || 'Failed to generate temporary 1-time link.', true);
        return;
      }
      if (newTab && !newTab.closed) {
        newTab.location.href = data.launchUrl;
      } else {
        router.push(data.launchUrl);
      }
    } catch (err) {
      if (newTab && !newTab.closed) {
        try { newTab.close(); } catch {}
      }
      showNotification(err.message || 'Failed to launch impersonation session.', true);
    } finally {
      setTimeout(() => {
        setLaunchingUserId(null);
      }, 1200);
    }
  };

  const loadMasterInvoices = async () => {
    setLoadingMasterInvoices(true);
    try {
      const res = await getAllMasterInvoices();
      if (res.success) {
        setMasterInvoices(res.invoices || []);
      }
    } catch (err) {
      console.error('loadMasterInvoices error:', err);
    } finally {
      setLoadingMasterInvoices(false);
    }
  };

  const loadTenantActiveUsersList = async (tId) => {
    setLoadingTenantUsers(true);
    try {
      const res = await getTenantActiveUsers(tId);
      if (res.success) {
        setTenantActiveUsers(res.activeUsers || []);
      } else {
        setTenantActiveUsers([]);
      }
    } catch (err) {
      console.error('loadTenantActiveUsersList error:', err);
      setTenantActiveUsers([]);
    } finally {
      setLoadingTenantUsers(false);
    }
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const snapshot = await getSaasMasterSnapshot();
      if (!snapshot.success) throw new Error(snapshot.error);
      const [catRes, cycleRes, tenantsRes, masterInvRes] = snapshot.data;

      if (catRes.success) {
        setCatalog(catRes.catalog || []);
        const ratesMap = {};
        (catRes.catalog || []).forEach(c => {
          ratesMap[c.process_code] = c.monthly_rate_per_user;
        });
        setCustomRates(ratesMap);
      }

      if (cycleRes.success) {
        setCycles(cycleRes.cycles || []);
        const discMap = {};
        (cycleRes.cycles || []).forEach(cy => {
          discMap[cy.cycle_code] = cy.discount_percent;
        });
        setDiscountInputs(discMap);
      }

      if (tenantsRes.success) {
        setTenants(tenantsRes.tenants || []);
      }

      if (masterInvRes.success) {
        setMasterInvoices(masterInvRes.invoices || []);
      }
      if (snapshot.sellerProfile) {
        setSellerProfile(normalizeSaasSellerProfile(snapshot.sellerProfile));
      }
    } catch (err) {
      console.error('Failed to load SaaS admin data:', err);
      setStatusMessage({text:err.message||'SaaS data could not be loaded. Please retry.',isError:true});
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let isMounted = true;
    const initData = async () => {
      try {
        const snapshot = await getSaasMasterSnapshot();
      if (!snapshot.success) throw new Error(snapshot.error);
      const [catRes, cycleRes, tenantsRes, masterInvRes] = snapshot.data;

        if (!isMounted) return;

        if (catRes.success) {
          setCatalog(catRes.catalog || []);
          const ratesMap = {};
          (catRes.catalog || []).forEach(c => {
            ratesMap[c.process_code] = c.monthly_rate_per_user;
          });
          setCustomRates(ratesMap);
        }

        if (cycleRes.success) {
          setCycles(cycleRes.cycles || []);
          const discMap = {};
          (cycleRes.cycles || []).forEach(cy => {
            discMap[cy.cycle_code] = cy.discount_percent;
          });
          setDiscountInputs(discMap);
        }

        if (tenantsRes.success) {
          setTenants(tenantsRes.tenants || []);
        }

        if (masterInvRes.success) {
          setMasterInvoices(masterInvRes.invoices || []);
        }
        if (snapshot.sellerProfile) {
          setSellerProfile(normalizeSaasSellerProfile(snapshot.sellerProfile));
        }
      } catch (err) {
        console.error('Failed to load SaaS admin data:', err);
      setStatusMessage({text:err.message||'SaaS data could not be loaded. Please retry.',isError:true});
      } finally {
        if (isMounted) setLoading(false);
      }
    };
    initData();
    return () => { isMounted = false; };
  }, []);

  const loadSignupRequests = useCallback(async () => {
    setLoadingSignups(true);
    try {
      const res = await getPendingWorkspaceRequests();
      if (res?.success) {
        setSignupRequests(Array.isArray(res.requests) ? res.requests : []);
        setSignupMigrationPending(Boolean(res.migrationPending));
      }
    } catch (err) {
      console.warn('loadSignupRequests warning:', err?.message);
    } finally {
      setLoadingSignups(false);
    }
  }, []);

  const loadCashfreeDashboard = useCallback(async () => {
    setLoadingCf(true);
    try {
      const res = await getMasterCashfreeDashboard();
      if (res?.success) {
        setCfDashboard({
          configStatus: res.configStatus || null,
          orders: Array.isArray(res.orders) ? res.orders : [],
          migrationPending: Boolean(res.migrationPending),
        });
      }
    } catch (err) {
      console.warn('loadCashfreeDashboard warning:', err?.message);
    } finally {
      setLoadingCf(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadSignupRequests();
      void loadCashfreeDashboard();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadSignupRequests, loadCashfreeDashboard]);

  const handleOpenSignupReview = (req) => {
    setReviewingSignup(req);
    setApproveDraft({
      trialDays: Number(req?.trial_days || 3),
      userSeats: Number(req?.requested_seats || 3),
      modules: Array.isArray(req?.requested_modules) && req.requested_modules.length > 0
        ? [...req.requested_modules]
        : ['LEADS_ONLY', 'TASK_DELEGATION', 'SMART_CHECKLIST', 'ATTENDANCE'],
    });
    setRejectDraftReason('');
  };

  const handleApproveSignup = async () => {
    if (!reviewingSignup || signupBusyId) return;
    setSignupBusyId(reviewingSignup.id);
    try {
      const res = await approveWorkspaceSignupRequest({
        requestId: reviewingSignup.id,
        trialDays: approveDraft.trialDays,
        userSeats: approveDraft.userSeats,
        processCodes: approveDraft.modules,
      });
      if (!res?.success) throw new Error(res?.error || 'Could not approve signup request.');
      showNotification(res.message);
      setReviewingSignup(null);
      await Promise.all([loadSignupRequests(), loadMasterData()]);
    } catch (err) {
      showNotification(err?.message || 'Approval failed.', true);
    } finally {
      setSignupBusyId(null);
    }
  };

  const handleRejectSignup = async (reqId) => {
    if (!reqId || signupBusyId) return;
    setSignupBusyId(reqId);
    try {
      const res = await rejectWorkspaceSignupRequest({
        requestId: reqId,
        reason: rejectDraftReason || 'Rejected by Master Admin',
      });
      if (!res?.success) throw new Error(res?.error || 'Could not reject request.');
      showNotification(res.message);
      setReviewingSignup(null);
      await loadSignupRequests();
    } catch (err) {
      showNotification(err?.message || 'Reject failed.', true);
    } finally {
      setSignupBusyId(null);
    }
  };

  const handleReverifyCashfree = async (merchantOrderId) => {
    if (!merchantOrderId || cfBusyOrderId) return;
    setCfBusyOrderId(merchantOrderId);
    try {
      const res = await reverifyMasterCashfreeOrder(merchantOrderId);
      if (!res?.success) throw new Error(res?.error || 'Re-verification failed.');
      showNotification(res.message || `Order ${merchantOrderId} status: ${res.status}`);
      await Promise.all([loadCashfreeDashboard(), loadMasterData()]);
    } catch (err) {
      showNotification(err?.message || 'Cashfree re-verify failed.', true);
    } finally {
      setCfBusyOrderId(null);
    }
  };

  const formatIstTimeShort = (val) => {
    if (!val) return '—';
    try {
      return new Date(val).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return '—';
    }
  };

  const showNotification = (msg, isError = false) => {
    setStatusMessage({ text: msg, isError });
    setTimeout(() => setStatusMessage(null), 4000);
  };

  const handleSavePrice = async (processCode) => {
    const rate = customRates[processCode];
    if (isNaN(rate) || rate < 0) {
      showNotification('Please enter a valid rate amount', true);
      return;
    }
    setSavingCode(processCode);
    try {
      const res = await updateProcessRate(processCode, rate);
      if (res.success) {
        showNotification(res.message);
        setCatalog(current => current.map(item => item.process_code === processCode ? {...item,monthly_rate_per_user:rate} : item));
      } else {
        showNotification(res.error || 'Failed to update process rate', true);
      }
    } catch (err) {
      showNotification(err.message, true);
    } finally {
      setSavingCode(null);
    }
  };

  const handleSaveDiscount = async (cycleCode) => {
    const disc = discountInputs[cycleCode];
    if (isNaN(disc) || disc < 0 || disc > 100) {
      showNotification('Please enter a discount percentage between 0 and 100', true);
      return;
    }
    setSavingCode(cycleCode);
    try {
      const res = await updateCycleDiscount(cycleCode, disc);
      if (res.success) {
        showNotification(res.message);
        setCycles(current => current.map(cycle => cycle.cycle_code === cycleCode ? {...cycle,discount_percent:disc} : cycle));
      } else {
        showNotification(res.error, true);
      }
    } catch (err) {
      showNotification(err.message, true);
    } finally {
      setSavingCode(null);
    }
  };

  const handleExtend = async (tenantId, months) => {
    setExtendingId(tenantId);
    try {
      const res = await extendTenantSubscription(tenantId, months);
      if (res.success) {
        showNotification(res.message);
        await loadData();
      } else {
        showNotification(res.error || 'Failed to extend subscription validity', true);
      }
    } catch (err) {
      showNotification(err.message, true);
    } finally {
      setExtendingId(null);
    }
  };

  const calculateSuggestedSeatPrice = (tenant, targetSeats, mode, months) => {
    if (!tenant) return 0;
    const currSeats = tenant.user_seat_limit || 5;
    const addSeats = Math.max(0, targetSeats - currSeats);
    const sub = tenant.subscription;
    const daysRemaining = Math.max(0, Number(sub?.days_remaining) || 0);

    let monthlyRatePerUser = 0;
    (tenant.entitlements || []).forEach(m => {
      const mod = catalog.find(c => c.process_code === m);
      monthlyRatePerUser += (tenant.module_rates?.[m] ?? mod?.monthly_rate_per_user ?? 0);
    });


    if (mode === 'SAME_EXPIRY') {
      return Math.round(addSeats * monthlyRatePerUser * (daysRemaining / 30));
    } else {
      return Math.round(targetSeats * monthlyRatePerUser * Number(months || 12));
    }
  };

  const handleOpenEditSeats = (t) => {
    setSeatModalTenant(t);
    const curr = t.user_seat_limit || 5;
    setNewSeatValue(curr);
    setSeatBillingMode('SAME_EXPIRY');
    setSeatExtendMonths(12);
    setSeatGstType('IGST');
    setSeatPaymentMode('UPI');
    setSeatTransactionId('');
    setSelectedHoldUserIds([]);
    setDowngradeReason('');
    const suggested = calculateSuggestedSeatPrice(t, curr, 'SAME_EXPIRY', 12);
    setSeatDealPrice(suggested);
    loadTenantActiveUsersList(t.id);
  };

  const handleSeatSeatsChange = (val) => {
    const num = Math.max(1, parseInt(val, 10) || 1);
    setNewSeatValue(num);
    const curr = seatModalTenant?.user_seat_limit || 5;
    if (num >= curr) {
      const suggested = calculateSuggestedSeatPrice(seatModalTenant, num, seatBillingMode, seatExtendMonths);
      setSeatDealPrice(suggested);
    }
  };

  const handleSeatModeChange = (mode) => {
    setSeatBillingMode(mode);
    const suggested = calculateSuggestedSeatPrice(seatModalTenant, newSeatValue, mode, seatExtendMonths);
    setSeatDealPrice(suggested);
  };

  const handleSeatMonthsChange = (months) => {
    setSeatExtendMonths(months);
    const suggested = calculateSuggestedSeatPrice(seatModalTenant, newSeatValue, 'EXTEND_VALIDITY', months);
    setSeatDealPrice(suggested);
  };

  const handleUpdateSeats = async () => {
  if (!seatModalTenant || operationBusy.current.has('seats')) return;
  operationBusy.current.add('seats');
  setProcessingSeats(true);
  try {
    const res = await updateTenantSeats(seatModalTenant.id, newSeatValue, requestFor('quick-seats', [seatModalTenant.id, newSeatValue, seatModalTenant.user_seat_limit]));
    if (!res.success) throw new Error(res.error);
    showNotification(res.message);
    setSeatModalTenant(null);
    await loadData();
  } catch (err) {
    showNotification(err.message, true);
  } finally {
    operationBusy.current.delete('seats');
    setProcessingSeats(false);
  }
};

  const handleProcessDowngradeSeats = async () => {
  if (!seatModalTenant || operationBusy.current.has('seats')) return;
  const excess = Math.max(0, tenantActiveUsers.length - Number(newSeatValue));
  if (selectedHoldUserIds.length < excess) {
    showNotification('Select enough eligible users for HOLD.', true);
    return;
  }
  operationBusy.current.add('seats');
  setProcessingDowngrade(true);
  try {
    const details = {
      tenantId: seatModalTenant.id,
      currentSeats: seatModalTenant.user_seat_limit,
      newSeats: Number(newSeatValue),
      holdUserIds: [...selectedHoldUserIds].sort(),
      reason: downgradeReason
    };
    const res = await reduceTenantSeatsAndHoldUsers({
      ...details,
      requestId: requestFor('downgrade', details)
    });
    if (!res.success) throw new Error(res.error);
    showNotification(res.message);
    setSeatModalTenant(null);
    setSelectedHoldUserIds([]);
    await loadData();
  } catch (err) {
    showNotification(err.message, true);
  } finally {
    operationBusy.current.delete('seats');
    setProcessingDowngrade(false);
  }
};

  const handleProcessAddonSeats = async invType => {
  if (!seatModalTenant || operationBusy.current.has('seats')) return;
  operationBusy.current.add('seats');
  setProcessingSeats(true);
  try {
    const details = {
      tenantId: seatModalTenant.id,
      currentSeats: seatModalTenant.user_seat_limit,
      newSeats: Number(newSeatValue),
      billingMode: seatBillingMode,
      monthsToAdd: seatExtendMonths,
      dealPrice: seatDealPrice,
      invoiceType: invType,
      paymentMode: seatPaymentMode,
      transactionId: seatTransactionId,
      gstType: seatGstType
    };
    const res = await processAddonSeatsAndInvoice({
      ...details,
      requestId: requestFor('addon', details)
    });
    if (!res.success) throw new Error(res.error);
    showNotification(res.message);
    setSeatModalTenant(null);
    await loadData();
    setActiveInvoiceData(res.invoice);
    setInvoiceTenant({
      ...seatModalTenant,
      user_seat_limit: res.newSeatLimit
    });
    setInvoiceType(invType);
    setInvoiceGstMode(res.invoice.gst_type);
  } catch (err) {
    showNotification(err.message, true);
  } finally {
    operationBusy.current.delete('seats');
    setProcessingSeats(false);
  }
};

  const handleOpenBillingHistory = async (t) => {
    setHistoryModalTenant(t);
    setLoadingHistory(true);
    try {
      const res = await getTenantBillingHistory(t.id);
      if (res.success) {
        setBillingHistoryList(res.invoices || []);
      } else {
        setBillingHistoryList([]);
        showNotification(res.error, true);
      }
    } catch (err) {
      console.error('Error fetching billing history:', err);
      setBillingHistoryList([]);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleViewHistoricalInvoice = (inv) => {
    if (!historyModalTenant) return;
    setActiveInvoiceData(inv);
    setInvoiceTenant(historyModalTenant);
    setInvoiceType(inv.invoice_type || (inv.status === 'PAID' ? 'tax_invoice' : 'proforma'));
    setInvoiceGstMode(inv.gst_type || (inv.tax_amount === 0 ? 'NON_GST' : 'IGST'));
    setPayAmount(inv.amount ?? 0);
  };

  const handleShareWhatsApp = (inv, tenant) => {
    const isNonGst = (inv?.gst_type === 'NON_GST') || (invoiceGstMode === 'NON_GST');
    const resolvedMeta = inv
      ? resolveSaasInvoicePeriodAndDiscount(inv, tenant?.subscription)
      : invoiceMeta;
    const subtotal = inv?.amount ?? (Number(payAmount) || tenant?.subscription?.amount || 0);
    const tax = isNonGst ? 0 : (inv?.tax_amount != null ? inv.tax_amount : Math.round(Number(subtotal) * 0.18));
    const total = isNonGst ? Number(subtotal) : (inv?.total_payable != null ? inv.total_payable : Math.round(Number(subtotal) * 1.18));
    const invNo = inv?.invoice_number || (invoiceType === 'tax_invoice' ? `INV-${tenant?.tenant_code || 'WS'}-PAID` : `PI-${tenant?.tenant_code || 'EST'}-01`);

    let typeLabel = invoiceType === 'tax_invoice' ? 'TAX INVOICE (PAID)' : 'PROFORMA INVOICE (ESTIMATE)';
    if (isNonGst) {
      typeLabel = invoiceType === 'tax_invoice' ? 'COMMERCIAL INVOICE (NON-GST / PAID)' : 'PROFORMA BILL (NON-GST / ESTIMATE)';
    }
    const fmtWaDate = (d) => d ? new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }) : null;
    const periodLine = (resolvedMeta?.startDate || resolvedMeta?.endDate)
      ? `📅 *Subscription Period:* ${fmtWaDate(resolvedMeta.startDate) || '—'} → ${fmtWaDate(resolvedMeta.endDate) || '—'}\n`
      : '';
    const discountLine = resolvedMeta?.discountAmount > 0
      ? `🏷️ *Gross Price:* ₹${Number(resolvedMeta.grossAmount).toLocaleString('en-IN')}\n🎁 *Discount (${resolvedMeta.discountPercent || 0}%):* - ₹${Number(resolvedMeta.discountAmount).toLocaleString('en-IN')}\n`
      : '';
    const seatsDesc = inv?.category === 'ADDON_MODULE' && inv?.requested_users
      ? `${inv.requested_users} Module Users`
      : inv?.additional_seats
        ? `+${inv.additional_seats} Additional Seats (Total Limit: ${inv.total_seats || tenant?.user_seat_limit} Users)`
        : `${tenant?.user_seat_limit || 5} User Seats`;

    const bankLines = (sellerProfile.account_name || sellerProfile.bank_name || sellerProfile.account_number || sellerProfile.ifsc_code || sellerProfile.upi_vpa)
      ? [
          sellerProfile.account_name ? `A/c Name: ${sellerProfile.account_name}` : '',
          [sellerProfile.bank_name ? `Bank: ${sellerProfile.bank_name}` : '', sellerProfile.account_number ? `A/c: ${sellerProfile.account_number}` : ''].filter(Boolean).join(' | '),
          [sellerProfile.ifsc_code ? `IFSC: ${sellerProfile.ifsc_code}` : '', sellerProfile.upi_vpa ? `UPI: ${sellerProfile.upi_vpa}` : ''].filter(Boolean).join(' | ')
        ].filter(Boolean).join('\n')
      : `Please contact ${sellerProfile.company_name} for bank/UPI transfer details.`;

    const text = `*${sellerProfile.company_name} - ${typeLabel}*
━━━━━━━━━━━━━━━━━━━━━━
🏢 *Client:* ${tenant?.name || ''}
📄 *Invoice #:* ${invNo}
${periodLine}👥 *Seats:* ${seatsDesc}
${discountLine}💰 *Subtotal:* ₹${Number(subtotal).toLocaleString('en-IN')}
🏛️ *GST:* ${isNonGst ? 'NIL (Non-GST Commercial Bill)' : `₹${Number(tax).toLocaleString('en-IN')} (18%)`}
💵 *Total Payable:* ₹${Number(total).toLocaleString('en-IN')}
📌 *Status:* ${invoiceType === 'tax_invoice' ? '✅ PAID & ACTIVE' : '⏳ PENDING PAYMENT'}
━━━━━━━━━━━━━━━━━━━━━━
🏦 *Bank / UPI Details:*
${bankLines}
━━━━━━━━━━━━━━━━━━━━━━
Thank you for choosing ${sellerProfile.company_name}!`;

    const url = `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  };

  const handleCreateClientWorkspace = async (planData, isDraft = false) => {
    if (operationBusy.current.has('create')) return;
    operationBusy.current.add('create');
    setCreateLoading(true);
    setCreateError(null);
    setCreateSuccess(null);

    try {
      const res = await createTenantWorkspace({
        requestId: requestFor('create', [newCompanyName,newAdminName,newAdminEmail,newAdminMobile,planData,createTrialDays,isDraft]),
        companyName: newCompanyName,
        adminEmail: newAdminEmail,
        adminPassword: newAdminPassword,
        adminName: newAdminName,
        adminMobile: newAdminMobile,
        processCodes: planData?.processCodes || ['LEADS_WITH_CALLING'],
        userSeats: planData?.seats || 5,
        cycleCode: planData?.cycleCode || 'YEARLY',
        trialDays: createTrialDays,
        isDraft,
        dealPrice: planData?.dealPrice,
        discountPercent: planData?.discountPercent,
        planPrice: planData?.planPrice,
        dealNotes: planData?.dealNotes
      });

      if (res.success) {
        setCreateSuccess(res.message);
        showNotification(res.message);
        await loadData();
        setTimeout(() => {
          setShowCreateTenantModal(false);
          setCreateStep(1);
          setNewCompanyName('');
          setNewAdminName('');
          setNewAdminEmail('');
          setNewAdminMobile('');
          setNewAdminPassword('');
          setCreateTrialDays(0);
          setCreateSuccess(null);
        }, 1500);
      } else {
        setCreateError(res.error || 'Failed to create workspace.');
      }
    } catch (err) {
      setCreateError(err.message || 'An error occurred.');
    } finally {
      operationBusy.current.delete('create');
      setCreateLoading(false);
    }
  };

  const handleOpenModulesModal = (t) => {
    setModulesModalTenant(t);
    setModulesModalError(null);
    setSelectedModuleKeys(new Set((t.entitlements || []).filter(key => !SAAS_INTERNAL_KEYS.has(key) && catalog.some(p => p.process_code === key))));
    const seatMap = {};
    for (const det of t.entitlement_details || []) {
      seatMap[det.module_key] = det.has_custom_seats ? det.licensed_seats : '';
    }
    setModuleSeatOverrides(seatMap);
    setSmtpLimitInput(t.smtp_accounts_limit || 1);
  };

  const handleToggleModuleKey = (code) => {
    const next = new Set(selectedModuleKeys);
    if (next.has(code)) {
      next.delete(code);
    } else {
      next.add(code);
    }
    setSelectedModuleKeys(next);
  };

  const handleSaveModules = async () => {
    if (!modulesModalTenant) return;
    setSavingModules(true);
    setModulesModalError(null);
    try {
      const [resEntitlements, resSmtp] = await Promise.all([
        updateTenantEntitlements(modulesModalTenant.id, Array.from(selectedModuleKeys), moduleSeatOverrides),
        updateTenantSmtpLimit(modulesModalTenant.id, smtpLimitInput)
      ]);
      if (resEntitlements.success && resSmtp.success) {
        await loadData();
        setModulesModalTenant(null);
        showNotification(`${resEntitlements.message} | SMTP quota updated to ${smtpLimitInput} account(s)!`);
        window.dispatchEvent(new CustomEvent('saas-billing-updated'));
      } else {
        const errMsg = resEntitlements.error || resSmtp.error || 'Failed to update modules & SMTP quota';
        setModulesModalError(errMsg);
        showNotification(errMsg, true);
      }
    } catch (err) {
      const errMsg = err?.message || 'Failed to save module settings.';
      setModulesModalError(errMsg);
      showNotification(errMsg, true);
    } finally {
      setSavingModules(false);
    }
  };

  const handleGrantTrial = async () => {
    if (!trialModalTenant) return;
    setGrantingTrial(true);
    try {
      const days = trialDaysInput === 'custom' ? parseInt(customTrialInput, 10) || 7 : parseInt(trialDaysInput, 10);
      const res = await extendTenantSubscriptionTrial(trialModalTenant.id, days);
      if (res.success) {
        showNotification(res.message);
        setTrialModalTenant(null);
        await loadData();
      } else {
        showNotification(res.error, true);
      }
    } catch (err) {
      showNotification(err.message, true);
    } finally {
      setGrantingTrial(false);
    }
  };

  const handleOpenTelephonyModal = async (t) => {
    setTelephonyModalTenant(t);
    setTelephonyLoading(true);
    setTelephonyShowToken(false);
    try {
      const res = await getTenantTelephonyConfig(t.id, t.name);
      if (res?.success && res.config) {
        setTelephonyMode(res.config.mode || 'managed');
        setTelephonyAuthId(res.config.auth_id || '');
        setTelephonyAuthToken(res.config.auth_token || '');
        setTelephonyFromNumber(res.config.from_number || '+918035340622');
        setTelephonySeatLimit(res.config.calling_seat_limit || 5);
      } else {
        setTelephonyMode(t.calling_mode || 'managed');
        setTelephonyAuthId('');
        setTelephonyAuthToken('');
        setTelephonyFromNumber('+918035340622');
        setTelephonySeatLimit(t.calling_seats_limit || 5);
      }
    } catch (err) {
      console.error('Failed to load tenant telephony config:', err);
    } finally {
      setTelephonyLoading(false);
    }
  };

  const handleSaveTelephonyConfig = async () => {
    if (!telephonyModalTenant) return;
    setTelephonySaving(true);
    try {
      const res = await updateTenantTelephonyConfig(
        telephonyModalTenant.id,
        telephonyModalTenant.name,
        {
          mode: telephonyMode,
          authId: telephonyAuthId,
          authToken: telephonyAuthToken,
          fromNumber: telephonyFromNumber,
          callingSeatLimit: telephonySeatLimit
        }
      );
      if (res?.success) {
        showNotification(res.message);
        setTelephonyModalTenant(null);
        await loadData();
      } else {
        showNotification(res?.error || 'Failed to update telephony configuration.', true);
      }
    } catch (err) {
      showNotification(err.message, true);
    } finally {
      setTelephonySaving(false);
    }
  };

  const estimateTenantRenewalBreakdown = (tenant, months = 12) => {
    if (!tenant) return { grossAmount: 0, discountAmount: 0, discountPercent: 0, netAmount: 0 };
    const enabledKeys = new Set(tenant.entitlements || []);
    const hasComboLeadCalling = enabledKeys.has('LEADS_WITH_CALLING');
    const detailMap = new Map((tenant.entitlement_details || []).map(d => [d.module_key, d]));
    const items = (catalog || [])
      .filter(p =>
        enabledKeys.has(p.process_code) &&
        p.is_active !== false &&
        !SAAS_INTERNAL_KEYS.has(p.process_code) &&
        !(hasComboLeadCalling && (p.process_code === 'LEADS_ONLY' || p.process_code === 'CALLING_STANDALONE'))
      );
    const matchedCycle = (cycles || []).find(c => (c.months_count ?? c.months) === months);
    const disc = Number(matchedCycle?.discount_percent || 0);
    const defaultSeats = Math.max(1, Number(tenant.user_seat_limit) || 5);
    const grossAmount = Math.round(items.reduce((sum, p) => {
      const rate = Number(tenant.module_rates?.[p.process_code] ?? p.monthly_rate_per_user ?? 0);
      const seats = detailMap.get(p.process_code)?.licensed_seats || defaultSeats;
      return sum + Math.round(rate * seats * months * 100) / 100;
    }, 0) * 100) / 100;

    const defaultMonths = SAAS_CYCLE_MONTHS[tenant.subscription?.billing_cycle] || 12;
    if (Number(tenant.subscription?.amount) > 0 && months === defaultMonths) {
      const netAmount = Math.round(Number(tenant.subscription.amount) * 100) / 100;
      const effGross = grossAmount >= netAmount ? grossAmount : netAmount;
      const discountAmount = Math.max(0, Math.round((effGross - netAmount) * 100) / 100);
      const discountPercent = effGross > 0 && discountAmount > 0 ? Math.round((discountAmount / effGross) * 10000) / 100 : disc;
      return { grossAmount: effGross, discountAmount, discountPercent, netAmount };
    }
    if (items.length === 0) return { grossAmount: 0, discountAmount: 0, discountPercent: disc, netAmount: 0 };
    const netAmount = Math.round(items.reduce((sum, p) => {
      const rate = Number(tenant.module_rates?.[p.process_code] ?? p.monthly_rate_per_user ?? 0);
      const seats = detailMap.get(p.process_code)?.licensed_seats || defaultSeats;
      const g = Math.round(rate * seats * months * 100) / 100;
      return sum + Math.round(g * (1 - disc / 100) * 100) / 100;
    }, 0) * 100) / 100;
    const discountAmount = Math.max(0, Math.round((grossAmount - netAmount) * 100) / 100);
    return { grossAmount, discountAmount, discountPercent: disc, netAmount };
  };

  const estimateTenantRenewalAmount = (tenant, months = 12) => {
    return estimateTenantRenewalBreakdown(tenant, months).netAmount;
  };

  const handleOpenInvoice = (tenant, type = 'proforma') => {
  const defaultMonths = SAAS_CYCLE_MONTHS[tenant.subscription?.billing_cycle] || 12;
  const brk = estimateTenantRenewalBreakdown(tenant, defaultMonths);
  setActiveInvoiceData(null);
  setInvoiceGstMode('IGST');
  setInvoiceTenant(tenant);
  setInvoiceType(type === 'tax_invoice' ? 'proforma' : type);
  setPayMonths(defaultMonths);
  setPayDiscountPct(brk.discountPercent);
  setPayAmount(brk.netAmount);
  setPayMode('UPI');
  setPayUtr('');
};

  const handleIssueRenewalProforma = async () => {
    if (!invoiceTenant || issuingProforma) return;
    const baseAmt = Number(payAmount === '' ? estimateTenantRenewalAmount(invoiceTenant, payMonths) : payAmount);
    if (!(baseAmt > 0)) {
      showNotification('Proforma amount must be greater than ₹0.', true);
      return;
    }
    setIssuingProforma(true);
    try {
      const res = await createRenewalProformaInvoice({
        tenantId: invoiceTenant.id,
        months: payMonths,
        amount: baseAmt,
        gstType: invoiceGstMode,
        discountPercent: payDiscountPct,
        requestId: requestFor('renewal_proforma', [invoiceTenant.id, payMonths, baseAmt, invoiceGstMode, payDiscountPct])
      });
      if (!res.success) throw new Error(res.error);
      showNotification(res.message);
      setActiveInvoiceData(res.invoice);
      setInvoiceGstMode(res.invoice.gst_type);
      setInvoiceType('proforma');
      setPayAmount(res.invoice.amount ?? baseAmt);
      if (res.invoice.discount_percent != null) setPayDiscountPct(res.invoice.discount_percent);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('saas-billing-updated'));
      }
      await Promise.all([loadData(), loadMasterInvoices()]);
    } catch (err) {
      showNotification(err.message, true);
    } finally {
      setIssuingProforma(false);
    }
  };

  const handleCancelMasterProforma = async (targetTenantId, invoiceNumber) => {
    if (!targetTenantId || !invoiceNumber) return;
    try {
      const res = await cancelPendingSaasProforma(targetTenantId, invoiceNumber, 'Cancelled by Master Admin');
      if (!res?.success) throw new Error(res?.error || 'Could not cancel proforma.');
      showNotification(res.message);
      if (historyModalTenant?.id === targetTenantId) {
        const histRes = await getTenantBillingHistory(targetTenantId);
        if (histRes?.success) setBillingHistoryList(histRes.invoices || []);
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('saas-billing-updated'));
      }
      await Promise.all([loadData(), loadMasterInvoices()]);
    } catch (err) {
      showNotification(err.message, true);
    }
  };

  const handleRecordPayment = async () => {
  if (!invoiceTenant || operationBusy.current.has('payment')) return;
  const resolvedAmount = Number(payAmount === '' ? 0 : payAmount);
  const cleanUtr = String(payUtr || '').trim();
  if (!(resolvedAmount > 0)) {
    showNotification('Paid Amount (₹) must be greater than 0 before generating a Tax Invoice.', true);
    return;
  }
  if (!cleanUtr) {
    showNotification('Enter a valid UTR / Transaction Reference ID before confirming payment.', true);
    return;
  }
  operationBusy.current.add('payment');
  setRecordingPay(true);
  try {
    const details = {
      tenantId: invoiceTenant.id,
      amount: resolvedAmount,
      paymentMode: payMode,
      transactionId: cleanUtr,
      months: payMonths,
      gstType: invoiceGstMode,
      sourceInvoiceNumber: activeInvoiceData?.invoice_type === 'proforma' ? activeInvoiceData.invoice_number : null
    };
    const res = await recordPaymentAndGenerateInvoice({
      ...details,
      requestId: requestFor('payment', [details, invoiceTenant.subscription?.valid_until])
    });
    if (!res.success) throw new Error(res.error);
    showNotification(res.message);
    setActiveInvoiceData(res.invoice);
    setInvoiceGstMode(res.invoice.gst_type);
    setInvoiceTenant({
      ...invoiceTenant,
      subscription: {
        ...invoiceTenant.subscription,
        valid_until: res.newExpiry,
        amount: res.invoice.amount
      }
    });
    setInvoiceType('tax_invoice');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('saas-billing-updated'));
    }
    await Promise.all([loadData(), loadMasterInvoices()]);
  } catch (err) {
    showNotification(err.message, true);
  } finally {
    operationBusy.current.delete('payment');
    setRecordingPay(false);
  }
};

  const handleSoftDelete = async () => {
    if (!deleteConfirmTenant) return;
    setDeletingWorkspace(true);
    try {
      const res = await softDeleteTenantWorkspace(deleteConfirmTenant.id);
      if (res.success) {
        showNotification(res.message);
        setDeleteConfirmTenant(null);
        await loadData();
      } else {
        showNotification(res.error, true);
      }
    } catch (err) {
      showNotification(err.message, true);
    } finally {
      setDeletingWorkspace(false);
    }
  };

  const handleRestore = async (t) => {
    try {
      const res = await restoreTenantWorkspace(t.id);
      if (res.success) {
        showNotification(res.message);
        await loadData();
      } else {
        showNotification(res.error, true);
      }
    } catch (err) {
      showNotification(err.message, true);
    }
  };

  const handlePermanentDelete = async () => {
    if (!permanentDeleteConfirmTenant) return;
    setDeletingWorkspace(true);
    try {
      const res = await permanentDeleteTenantWorkspace(permanentDeleteConfirmTenant.id);
      if (res.success) {
        showNotification(res.message);
        setPermanentDeleteConfirmTenant(null);
        await loadData();
      } else {
        showNotification(res.error, true);
      }
    } catch (err) {
      showNotification(err.message, true);
    } finally {
      setDeletingWorkspace(false);
    }
  };

  const handleOpenEditValidity = tenant => {
    setEditValidityTenant(tenant);
    setValidityError(null);
    const expiry = tenant.subscription?.valid_until || new Date(Date.now() + 7 * 86400000);
    setInputValidityDate(saasDateKey(expiry));
    const rawTenantStatus = String(tenant.raw_status || '').toUpperCase();
    const rawSubStatus = String(tenant.subscription?.status || tenant.status || '').toUpperCase();
    const allowed = new Set(['ACTIVE', 'TRIAL', 'EXPIRED', 'SUSPENDED', 'DRAFT']);
    const resolved = rawTenantStatus === 'SUSPENDED'
      ? 'SUSPENDED'
      : rawSubStatus === 'EXPIRING_SOON'
        ? 'ACTIVE'
        : allowed.has(rawSubStatus)
          ? rawSubStatus
          : 'ACTIVE';
    setInputValidityStatus(resolved);
  };

  const handleSaveValidity = async () => {
    if (!editValidityTenant) return;
    setSavingValidity(true);
    setValidityError(null);
    try {
      const res = await updateTenantValidityAndStatus({
        tenantId: editValidityTenant.id,
        validUntil: inputValidityDate,
        status: inputValidityStatus
      });
      if (res.success) {
        showNotification(res.message);
        setEditValidityTenant(null);
        await loadData();
      } else {
        setValidityError(res.error || 'Failed to update validity');
        showNotification(res.error, true);
      }
    } catch (err) {
      setValidityError(err.message);
      showNotification(err.message, true);
    } finally {
      setSavingValidity(false);
    }
  };

  const handleAddNewModule = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!newModCode.trim() || !newModName.trim()) {
      setAddModuleError('Module Code aur Display Name required hain!');
      return;
    }
    setAddingModule(true);
    setAddModuleError(null);
    try {
      const res = await addNewProcessModule({
        processCode: newModCode,
        displayName: newModName,
        category: newModCategory,
        description: newModDesc,
        monthlyRate: newModRate
      });
      if (res.success) {
        showNotification(res.message);
        setShowAddModuleModal(false);
        setNewModCode('');
        setNewModName('');
        setNewModDesc('');
        setNewModRate(99);
        await loadData();
      } else {
        setAddModuleError(res.error || 'Failed to add module');
      }
    } catch (err) {
      setAddModuleError(err.message);
    } finally {
      setAddingModule(false);
    }
  };

  const invoiceBase = Number(activeInvoiceData?.amount ?? (payAmount === '' ? invoiceTenant?.subscription?.amount : payAmount)) || 0;
  const invoiceTotals = saasInvoiceTotals(Math.max(0, invoiceBase), activeInvoiceData?.gst_type || invoiceGstMode, activeInvoiceData);
  const draftBrk = invoiceTenant ? estimateTenantRenewalBreakdown(invoiceTenant, payMonths) : { grossAmount: 0, discountAmount: 0, discountPercent: 0, netAmount: 0 };
  const draftPeriod = invoiceTenant ? computeRenewalPeriodDates(invoiceTenant.subscription?.valid_until, payMonths) : { startDate: null, endDate: null };
  const invoiceMeta = activeInvoiceData
    ? resolveSaasInvoicePeriodAndDiscount(activeInvoiceData, invoiceTenant?.subscription)
    : (() => {
        const net = Math.max(0, Math.round(invoiceBase * 100) / 100);
        const gross = draftBrk.grossAmount >= net ? draftBrk.grossAmount : net;
        const discAmt = Math.max(0, Math.round((gross - net) * 100) / 100);
        const discPct = gross > 0 && discAmt > 0 ? Math.round((discAmt / gross) * 10000) / 100 : (Number(payDiscountPct) || 0);
        return {
          startDate: draftPeriod.startDate,
          endDate: draftPeriod.endDate,
          grossAmount: gross,
          discountAmount: discAmt,
          discountPercent: discPct,
          netAmount: net
        };
      })();

  const activeTenants = tenants.filter(t => t.status !== 'DRAFT' && t.status !== 'DELETED');
  const draftTenants = tenants.filter(t => t.status === 'DRAFT');
  const deletedTenants = tenants.filter(t => t.status === 'DELETED');

  const displayedTenants = workspaceSubTab === 'draft'
    ? draftTenants
    : workspaceSubTab === 'deleted'
      ? deletedTenants
      : activeTenants;

  const pendingCnt = masterInvoices.filter(i => String(i.status || '').toUpperCase() === 'PENDING').length;
  const expiringCnt = tenants.filter(t => !t.is_master_hq && t.status !== 'DELETED' && t.status !== 'DRAFT' && (t.subscription?.is_expired || t.subscription?.is_expiring_soon || (t.subscription?.days_remaining != null && t.subscription.days_remaining <= 15))).length;
  const views = [
    { id: 'pricing', label: 'Pricing Catalog', icon: DollarSign },
    { id: 'tenants', label: 'Workspaces 360°', icon: Building, count: tenants.length },
    { id: 'modules', label: 'Modules & Quotas', icon: Sliders },
    { id: 'telephony', label: 'Telephony & SMTP', icon: Phone },
    { id: 'billing', label: 'Master Invoices', icon: Receipt, count: masterInvoices.length },
    { id: 'requests', label: 'Pending Requests', icon: Bell, count: pendingCnt },
    { id: 'trials', label: 'Trials & Expiry', icon: Clock, count: expiringCnt },
    { id: 'analytics', label: 'Usage & Matrix', icon: BarChart3 },
  ];

  return (
    <div className={styles.workspace} data-spc-module-theme>
      <header className="crm-saas-card mb-4">
        <div className={styles.heading}>
          <div className="flex items-center gap-3 min-w-0">
            <span className={styles.symbol}><Building size={22} /></span>
            <div>
              <div className="flex items-center flex-wrap gap-2">
                <h1 className="m-0 text-xl font-bold tracking-tight">SaaS Master</h1>
                <span className={styles.badge}><ShieldCheck size={13} /> Master Admin</span>
              </div>
              <p className="hidden md:block m-0 mt-1 text-sm text-muted">Manage workspace subscriptions, pricing and billing.</p>
            </div>
          </div>
          <button type="button" onClick={loadData} disabled={loading}
            className="crm-saas-btn-secondary inline-flex items-center gap-2 px-3 py-2 text-sm cursor-pointer">
            <RefreshCw size={15} className={loading ? 'spin' : ''} /> Refresh
          </button>
        </div>
        <CRMTabs id="saas-master" className={`${styles.tabs} no-scrollbar max-md:flex-nowrap! max-md:overflow-x-auto! max-md:whitespace-nowrap!`} label="SaaS Master views"
          value={activeTab} onChange={handleTabSwitch} items={views} />
      </header>
      <div role="tabpanel" id={`saas-master-panel-${activeTab}`}
        aria-labelledby={`saas-master-tab-${activeTab}`} className={styles.panel}>

      {/* Status Toast */}
      {statusMessage && (
        <div
          role={statusMessage.isError ? 'alert' : 'status'}
          className={`px-5 py-3 rounded-lg mb-5 text-sm font-medium flex items-center gap-2 border border-solid ${
            statusMessage.isError
              ? 'bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/25'
              : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
          }`}
        >
          {statusMessage.isError ? <AlertTriangle size={18} className="shrink-0" /> : <CheckCircle2 size={18} className="shrink-0" />}
          {statusMessage.text}
        </div>
      )}

      {/* TAB 1: PRICING & DISCOUNTS */}
      {activeTab === 'pricing' && (
        <div className="flex flex-col min-w-0 gap-4">
          <dl className={`${styles.statGrid} m-0`}>
            {[
              [Building, 'Workspaces', tenants.length],
              [Sliders, 'Active modules', catalog.filter(item => item.is_active !== false).length],
              [Calendar, 'Billing cycles', cycles.length],
              [Clock, 'Expired or due in 15 days', expiringCnt],
            ].map(([Icon, label, value]) => (
              <div key={label} className={styles.stat}>
                <dt className="flex items-center gap-2 min-w-0"><span className={styles.symbol}><Icon size={18} /></span>{label}</dt>
                <dd className="shrink-0 tabular-nums">{loading ? '…' : value}</dd>
              </div>
            ))}
          </dl>
          <SaasPlanManager />
          <SaasMasterBillingControl />
          <SaasMasterGrowthPanel />
          <div className="crm-saas-card p-4 sm:p-5">
            <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
              <div>
                <h2 className="m-0 text-base font-bold">Monthly module rates</h2>
                <p className="hidden md:block mt-1 mb-0 text-sm text-muted">Saved rates apply to the pricing calculator and client invoices.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModuleModal(true);
                    setAddModuleError(null);
                    setNewModCode('');
                    setNewModName('');
                    setNewModCategory('OPERATIONS');
                    setNewModDesc('');
                    setNewModRate(99);
                  }}
                  className="crm-saas-btn-primary inline-flex items-center gap-2 px-3 py-2 text-sm cursor-pointer"
                >
                  <PlusCircle size={16} /> Add module
                </button>
                <TableViewToggle view={pricingView} onChange={setPricingView} style={{ marginLeft: 0 }} />
              </div>
            </div>

            <SaasDataTable id="pricing" label="Monthly module rates" view={pricingView} hideToggle
              widths={[150, 180, 145, 225, 172, 122]} minWidths={[90, 110, 95, 120, 145]}>
              <table className="text-sm text-left">
                <thead>
                  <tr className="border-0 border-b border-solid border-line text-left text-muted">
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Module Name</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Description</th>
                    <th className="px-4 py-3 w-[200px]">Rate (₹ / User / Mo)</th>
                    <th className="px-4 py-3 w-[120px]">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {catalog.map(item => (
                    <tr key={item.process_code} className="border-0 border-b border-solid border-line">
                      <td className="px-4 py-3 font-mono font-semibold text-[13px] text-ink">
                        {item.process_code}
                      </td>
                      <td className="px-4 py-3 font-semibold text-ink">
                        {item.display_name}
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-xs px-2 py-0.5 rounded-md bg-raised border border-solid border-line text-muted font-medium">
                          {item.category}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-muted text-[13px]">
                        {item.description}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-ink">₹</span>
                          <input
                            type="number"
                            value={customRates[item.process_code] ?? item.monthly_rate_per_user}
                            onChange={(e) => setCustomRates({ ...customRates, [item.process_code]: Number(e.target.value) })}
                            aria-label={`Monthly rate for ${item.display_name}`}
                            className="crm-saas-input w-full min-w-0 px-2 py-1.5 text-sm font-semibold tabular-nums border border-solid border-line-strong"
                          />
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <button
                          onClick={() => handleSavePrice(item.process_code)}
                          disabled={savingCode === item.process_code}
                          aria-label={`Save rate for ${item.display_name}`}
                          className="crm-saas-btn-primary inline-flex items-center gap-1 px-2.5 py-2 text-xs border-0 cursor-pointer"
                        >
                          <Save size={13} /> {savingCode === item.process_code ? 'Saving...' : 'Save'}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!catalog.length && <tr><td colSpan={6} className="text-center text-muted py-8">
                    {loading ? 'Loading module rates…' : 'No modules to display.'}
                  </td></tr>}
                </tbody>
              </table>
            </SaasDataTable>
          </div>

          {/* Billing Cycle Discounts */}
          <div className="crm-saas-card p-4 sm:p-5">
            <h2 className="m-0 text-base font-bold">Billing cycle discounts</h2>
            <p className="mt-1 mb-4 text-sm text-muted">Set the percentage discount for each billing period.</p>
            <div className={styles.fields}>
              {cycles.map(cycle => (
                <div key={cycle.cycle_code} className="bg-raised rounded-xl border border-solid border-line p-4">
                  <div className="font-semibold text-sm mb-2">{cycle.display_name}</div>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                      <input
                        type="number"
                        value={discountInputs[cycle.cycle_code] ?? cycle.discount_percent}
                        onChange={(e) => setDiscountInputs({ ...discountInputs, [cycle.cycle_code]: Number(e.target.value) })}
                        aria-label={`Discount for ${cycle.display_name}`}
                        className="crm-saas-input w-full py-2 pl-3 pr-8 font-semibold text-sm tabular-nums"
                      />
                      <Percent size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                    </div>
                    <button
                      onClick={() => handleSaveDiscount(cycle.cycle_code)}
                      disabled={savingCode === cycle.cycle_code}
                      aria-label={`Update discount for ${cycle.display_name}`}
                      className="crm-saas-btn-secondary text-sm px-3 py-2 cursor-pointer"
                    >
                      {savingCode === cycle.cycle_code ? 'Saving...' : 'Update'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CLIENT WORKSPACES (360° KUNDLI + DIRECTORY) */}
      {effectiveTab === 'tenants' && (() => {
        const selectedTenant =
          tenants.find(t => t.id === selectedCockpitTenantId) ||
          activeTenants.find(t => !t.is_master_hq && t.tenant_code === 'TNT00002') ||
          activeTenants.find(t => !t.is_master_hq) ||
          activeTenants[0] ||
          tenants[0] ||
          null;

        const openTenantKundli = (t, targetSubTab = null) => {
          if (!t?.id) return;
          setSelectedCockpitTenantId(t.id);
          setWorkspaceMode('cockpit');
          const nextSub = targetSubTab || activeCockpitTab || 'overview';
          setCockpitSubTab(nextSub);
          if (activeTab === 'modules' || activeTab === 'telephony') {
            handleTabSwitch('tenants');
          }
          if (nextSub === 'users') {
            loadCockpitUsers(t.id);
          }
        };

        return (
        <div className="flex flex-col gap-4">
          {/* Pending New Tenant Workspace Approvals Queue (3-Day / 3-Seat Trial) */}
          {(() => {
            const pendingSignups = signupRequests.filter(r => r.status === 'PENDING_APPROVAL');
            const publicSignupUrl = typeof window !== 'undefined'
              ? `${window.location.origin}/workspace-signup`
              : 'https://app.supujacreations.com/workspace-signup';
            return (
              <div
                className={`crm-saas-card min-w-0 ${styles.compact} px-4 py-3.5 border border-solid ${
                  pendingSignups.length > 0 ? 'border-amber-500/45 bg-amber-500/10' : 'border-line bg-surface'
                }`}
              >
                <div className="flex justify-between items-center flex-wrap gap-2.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-extrabold text-sm text-ink inline-flex items-center gap-1.5">
                      <Users size={16} className={pendingSignups.length > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-blue-600 dark:text-blue-400'} />
                      Workspace requests · Trials and paid orders
                    </span>
                    <span
                      className={`text-[11.5px] font-extrabold px-2 py-0.5 rounded-full tabular-nums ${
                        pendingSignups.length > 0
                          ? 'bg-amber-500 text-white'
                          : 'bg-slate-500/15 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {pendingSignups.length} Pending
                    </span>
                    {signupMigrationPending && (
                      <span className="text-[11.5px] text-amber-700 dark:text-amber-300 font-bold">
                        (Apply migration 76 in Supabase)
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          navigator.clipboard?.writeText(publicSignupUrl);
                          setCopiedSignupLink(true);
                          setTimeout(() => setCopiedSignupLink(false), 2000);
                        } catch { /* ignore */ }
                      }}
                      className="crm-saas-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-blue-700 dark:text-blue-300 text-xs font-bold border border-solid border-line-strong cursor-pointer"
                      title={publicSignupUrl}
                    >
                      {copiedSignupLink ? <CheckCircle2 size={13} className="text-emerald-600 dark:text-emerald-400" /> : <Copy size={13} />}
                      {copiedSignupLink ? 'Signup Link Copied' : 'Copy /workspace-signup Link'}
                    </button>
                    <button
                      type="button"
                      onClick={loadSignupRequests}
                      disabled={loadingSignups}
                      className="crm-saas-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-ink text-xs font-semibold border border-solid border-line-strong cursor-pointer"
                    >
                      <RefreshCw size={12} className={loadingSignups ? 'animate-spin' : ''} /> Refresh
                    </button>
                  </div>
                </div>

                {pendingSignups.length > 0 && (
                  <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(min(100%,290px),1fr))] gap-2.5">
                    {pendingSignups.map(req => (
                      <div key={req.id} className="bg-surface border border-solid border-amber-500/35 rounded-lg px-3.5 py-3 flex flex-col gap-1.5">
                        <div className="flex justify-between items-start gap-2">
                          <div className="min-w-0">
                            <div className="font-extrabold text-sm text-ink">{req.company_name}</div>
                            <div className="text-xs text-muted tabular-nums">{req.admin_name} • {req.admin_mobile}</div>
                            <div className="text-xs text-indigo-700 dark:text-indigo-300 truncate">{req.admin_email}</div>
                          </div>
                          <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-solid border-amber-500/25 whitespace-nowrap tabular-nums">
                            {req.commercial?.intent==='buy' ? 'Paid order · '+req.commercial.selection.planId+' · '+req.commercial.selection.months+'m' : (req.trial_days||3)+'d'} / {req.requested_seats || 3}u
                          </span>
                        </div>
                        <div className="text-[11px] text-muted">
                          Modules: {(Array.isArray(req.requested_modules) ? req.requested_modules : []).join(', ') || 'None'}
                        </div>
                        <div className="flex justify-between items-center mt-1 gap-1.5">
                          <span className="text-[11px] text-muted tabular-nums">{formatIstTimeShort(req.created_at)} IST</span>
                          <button
                            type="button"
                            onClick={() => handleOpenSignupReview(req)}
                            className="px-3 py-1.5 rounded-md border-0 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer transition-colors"
                          >
                            Review &amp; Approve
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Top Scalable Workspace Selector Bar (Searchable Combobox + Directory Switcher) */}
          <div className={`crm-saas-card min-w-0 ${styles.compact} px-4 py-3.5`}>
            <div className="flex justify-between items-center flex-wrap gap-2.5">
              <div className="flex items-center gap-2 flex-wrap flex-[1_1_420px]">
                <button
                  type="button"
                  onClick={() => {
                    setTenantPickerOpen(false);
                    if (activeTab === 'modules' || activeTab === 'telephony') handleTabSwitch('tenants');
                    setWorkspaceMode('directory');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-solid text-xs font-bold cursor-pointer whitespace-nowrap tabular-nums transition-colors ${
                    workspaceMode === 'directory'
                      ? 'border-indigo-950 bg-indigo-950 text-white'
                      : 'border-line-strong bg-surface text-ink hover:bg-raised'
                  }`}
                >
                  📋 All Workspaces ({tenants.length})
                </button>

                {/* Scalable Searchable Workspace Dropdown (Supports 1 to 1,000+ Tenants) */}
                <div ref={tenantPickerRef} className="relative flex-[1_1_280px] max-w-[460px]">
                  <button
                    type="button"
                    onClick={() => {
                      setTenantPickerOpen(prev => !prev);
                      setTenantPickerQuery('');
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3.5 py-2 rounded-lg border-solid text-ink text-[13px] font-bold cursor-pointer text-left transition-colors ${
                      workspaceMode === 'cockpit'
                        ? 'border-2 border-accent bg-indigo-500/10'
                        : 'border border-line-strong bg-surface hover:bg-raised'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 min-w-0 overflow-hidden">
                      <Search size={14} className="text-accent shrink-0" />
                      <span className="overflow-hidden text-ellipsis whitespace-nowrap">
                        {selectedTenant ? `${selectedTenant.is_master_hq ? '👑 ' : '🏢 '}${selectedTenant.name}` : 'Select Workspace...'}
                      </span>
                      {selectedTenant?.tenant_code && (
                        <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 shrink-0 tabular-nums">
                          {selectedTenant.tenant_code}
                        </span>
                      )}
                      {selectedTenant?.status && (
                        <span
                          className={`text-[10.5px] font-extrabold px-1.5 py-0.5 rounded-full shrink-0 ${
                            selectedTenant.is_master_hq
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : (selectedTenant.status === 'EXPIRED' || selectedTenant.subscription?.is_expired)
                                ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                : selectedTenant.status === 'TRIAL'
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {selectedTenant.is_master_hq ? 'HQ' : selectedTenant.status}
                        </span>
                      )}
                    </span>
                    <ChevronDown
                      size={15}
                      className={`text-accent shrink-0 transition-transform duration-150 ${tenantPickerOpen ? 'rotate-180' : ''}`}
                    />
                  </button>

                  {tenantPickerOpen && (() => {
                    const pq = tenantPickerQuery.trim().toLowerCase();
                    const pickerList = tenants.filter(item => {
                      if (item.status === 'DELETED') return false;
                      const st = String(item.status || '').toUpperCase();
                      if (tenantPickerStatus === 'ACTIVE' && st !== 'ACTIVE') return false;
                      if (tenantPickerStatus === 'TRIAL' && st !== 'TRIAL') return false;
                      if (tenantPickerStatus === 'EXPIRING' && st !== 'EXPIRING_SOON' && st !== 'EXPIRING SOON' && !item.subscription?.is_expiring_soon) return false;
                      if (tenantPickerStatus === 'EXPIRED' && st !== 'EXPIRED' && !item.subscription?.is_expired) return false;
                      if (!pq) return true;
                      return (
                        String(item.name || '').toLowerCase().includes(pq) ||
                        String(item.tenant_code || '').toLowerCase().includes(pq) ||
                        String(item.primary_contact_email || '').toLowerCase().includes(pq)
                      );
                    });

                    return (
                      <div className="absolute top-[calc(100%+6px)] left-0 w-[min(480px,92vw)] bg-surface border border-solid border-line-strong rounded-xl shadow-[0_20px_40px_-12px_rgba(15,23,42,0.22)] z-[120] overflow-hidden">
                        <div className="p-2.5 border-0 border-b border-solid border-line bg-raised flex flex-col gap-2">
                          <div className="relative">
                            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                            <input
                              type="text"
                              autoFocus
                              value={tenantPickerQuery}
                              onChange={(e) => setTenantPickerQuery(e.target.value)}
                              placeholder="Search company name, TNT code, admin email..."
                              className="crm-saas-input w-full py-2 pr-3 pl-8 text-[13px] text-ink border border-solid border-line-strong"
                            />
                          </div>
                          <div className="flex gap-1.5 flex-wrap">
                            {[
                              { id: 'ALL', label: 'All' },
                              { id: 'ACTIVE', label: 'Active' },
                              { id: 'TRIAL', label: 'Trial' },
                              { id: 'EXPIRING', label: 'Expiring' },
                              { id: 'EXPIRED', label: 'Expired' }
                            ].map(f => (
                              <button
                                key={f.id}
                                type="button"
                                onClick={() => setTenantPickerStatus(f.id)}
                                className={`px-2.5 py-0.5 rounded-full border border-solid text-[11px] font-bold cursor-pointer transition-colors ${
                                  tenantPickerStatus === f.id
                                    ? 'border-accent bg-accent text-white'
                                    : 'border-line-strong bg-surface text-muted hover:text-ink'
                                }`}
                              >
                                {f.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="max-h-[320px] overflow-y-auto">
                          {pickerList.length === 0 ? (
                            <div className="p-5 text-center text-xs text-muted">
                              No workspace matches &quot;{tenantPickerQuery}&quot;.
                            </div>
                          ) : pickerList.map(item => {
                            const isCurrent = selectedTenant?.id === item.id && workspaceMode === 'cockpit';
                            const isExp = item.status === 'EXPIRED' || item.subscription?.is_expired;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                  openTenantKundli(item);
                                  setTenantPickerOpen(false);
                                }}
                                className={`w-full text-left px-3.5 py-2.5 border-0 border-b border-solid border-line cursor-pointer flex justify-between items-center gap-2 transition-colors ${
                                  isCurrent ? 'bg-indigo-500/12' : 'bg-surface hover:bg-raised'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-bold text-[13px] text-ink">
                                      {item.is_master_hq ? '👑' : '🏢'} {item.name}
                                    </span>
                                    <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-bold tabular-nums">
                                      {item.tenant_code}
                                    </span>
                                  </div>
                                  <div className="text-[11.5px] text-muted mt-0.5 tabular-nums">
                                    {item.primary_contact_email || '—'} • {item.active_users_count}/{item.user_seat_limit} Users
                                  </div>
                                </div>
                                <span
                                  className={`text-[10.5px] font-extrabold px-2 py-0.5 rounded-full shrink-0 ${
                                    item.is_master_hq
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                      : isExp
                                        ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                        : item.status === 'TRIAL'
                                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  }`}
                                >
                                  {item.is_master_hq ? 'HQ' : item.status}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {(draftTenants.length > 0 || deletedTenants.length > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      setTenantPickerOpen(false);
                      if (activeTab === 'modules' || activeTab === 'telephony') handleTabSwitch('tenants');
                      setWorkspaceMode('directory');
                      setWorkspaceSubTab(draftTenants.length > 0 ? 'draft' : 'deleted');
                    }}
                    className="crm-saas-btn-secondary px-3 py-2 text-muted text-xs font-semibold border border-solid border-line-strong cursor-pointer whitespace-nowrap tabular-nums"
                  >
                    📝 Drafts ({draftTenants.length}) • 🗑️ ({deletedTenants.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateTenantModal(true);
                    setCreateStep(1);
                    setCreateError(null);
                    setCreateSuccess(null);
                  }}
                  className="crm-saas-btn-primary inline-flex items-center gap-1.5 px-4 py-2 font-bold text-[13px] border-0 cursor-pointer whitespace-nowrap"
                >
                  <PlusCircle size={15} /> + Create Client Workspace
                </button>
              </div>
            </div>
          </div>

          {/* MODE A: SELECTED TENANT 360° COCKPIT ("SAARI KUNDLI") */}
          {workspaceMode === 'cockpit' && selectedTenant?.id && !selectedTenant.is_master_hq && (
            <SubscriptionReview key={selectedTenant.id} tenant={selectedTenant} />
          )}
          {workspaceMode === 'cockpit' && selectedTenant && (() => {
            const t = selectedTenant;
            const isDefault = t.id === '00000000-0000-0000-0000-000000000001';
            const sub = t.subscription;
            const expiryFormatted = sub?.valid_until
              ? new Date(sub.valid_until).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })
              : 'N/A';
            const allDetails = Array.isArray(t.entitlement_details) ? t.entitlement_details : [];
            const billableDetails = allDetails.filter(d => !d.included_in_combo);
            const overLimitMods = billableDetails.filter(d => Number(d.licensed_seats || 0) > 0 && Number(d.used_seats ?? 0) > Number(d.licensed_seats || 0));
            const tenantInvoices = masterInvoices.filter(inv => inv.tenant_id === t.id);
            const filteredTenantInvoices = tenantInvoices.filter(inv => {
              const st = String(inv.status || '').toUpperCase();
              if (cockpitInvoiceFilter === 'PAID') return st === 'PAID';
              if (cockpitInvoiceFilter === 'PENDING') return st === 'PENDING';
              if (cockpitInvoiceFilter === 'VOID') return st === 'VOID' || st === 'CANCELLED';
              return true;
            });
            const tel = t.telephony_config || {};
            const isByoc = (t.calling_mode || tel.mode) === 'byoc';
            const cachedUsers = cockpitUsersMap[t.id] || { active: [], held: [] };

            return (
              <div className={`crm-saas-card min-w-0 ${styles.compact} p-5 flex flex-col gap-4`}>
                {/* Selected Tenant Top Banner */}
                <div className="flex justify-between items-start flex-wrap gap-3.5 pb-3.5 border-0 border-b border-solid border-line">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="m-0 text-xl font-extrabold text-ink">{t.name}</h2>
                      <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-md bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-solid border-indigo-500/25 tabular-nums">
                        {t.tenant_code}
                      </span>
                      <span
                        className={`text-[11.5px] font-extrabold px-2.5 py-0.5 rounded-full ${
                          (t.status === 'EXPIRED' || sub?.is_expired)
                            ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                            : t.status === 'TRIAL'
                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        {t.status}
                      </span>
                    </div>
                    <div className="text-[13px] text-muted mt-1 flex gap-3.5 flex-wrap">
                      {t.primary_contact_email && <span>✉️ <strong className="text-ink">{t.primary_contact_email}</strong></span>}
                      {t.primary_contact_mobile && <span className="tabular-nums">📱 {t.primary_contact_mobile}</span>}
                      <span className="tabular-nums">🏢 {(t.branches || []).length} Branch{(t.branches || []).length === 1 ? '' : 'es'}</span>
                    </div>
                  </div>

                  {/* Quick Primary Actions */}
                  <div className="flex gap-1.5 flex-wrap items-center">
                    <button
                      type="button"
                      onClick={() => handleOpenImpersonateWorkspace(t)}
                      className="px-3 py-1.5 rounded-lg border border-solid border-emerald-500/40 bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-bold cursor-pointer inline-flex items-center gap-1 transition-colors"
                    >
                      <LogIn size={13} /> Login as User
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenInvoice(t, sub?.status === 'ACTIVE' ? 'tax_invoice' : 'proforma')}
                      className="px-3 py-1.5 rounded-lg border border-solid border-purple-500/40 bg-purple-500/12 hover:bg-purple-500/20 text-purple-700 dark:text-purple-300 text-xs font-bold cursor-pointer inline-flex items-center gap-1 transition-colors"
                    >
                      <FileText size={13} /> New Invoice / PI
                    </button>
                    {!t.is_master_hq && (
                      <>
                        <button
                          type="button"
                          onClick={() => { setTrialModalTenant(t); setTrialDaysInput(7); setCustomTrialInput(''); }}
                          className="px-2.5 py-1.5 rounded-lg border border-solid border-amber-500/40 bg-amber-500/12 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-xs font-bold cursor-pointer transition-colors"
                        >
                          🎁 Trial
                        </button>
                        <button type="button" onClick={() => handleExtend(t.id, 1)} disabled={extendingId === t.id} className="crm-saas-btn-secondary px-2.5 py-1.5 text-xs font-bold border border-solid border-line-strong cursor-pointer">+1M</button>
                        <button type="button" onClick={() => handleExtend(t.id, 6)} disabled={extendingId === t.id} className="px-2.5 py-1.5 rounded-lg border border-solid border-blue-500/40 bg-blue-500/12 hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 text-xs font-bold cursor-pointer transition-colors">+6M</button>
                        <button type="button" onClick={() => handleExtend(t.id, 12)} disabled={extendingId === t.id} className="px-2.5 py-1.5 rounded-lg border-0 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer transition-colors">+1Y</button>
                      </>
                    )}
                    {!isDefault && !t.is_master_hq && (
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmTenant(t)}
                        className="px-2.5 py-1.5 rounded-lg border border-solid border-red-500/35 bg-red-500/12 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-bold cursor-pointer inline-flex items-center transition-colors"
                        title="Move to Deleted Archive"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>

                {/* 4 Quick Summary Tiles for Selected Tenant */}
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-3">
                  <div className="px-3.5 py-3 rounded-lg bg-raised border border-solid border-line">
                    <div className="text-[11px] font-bold text-muted uppercase tracking-wide">User Seats (Active / Limit)</div>
                    <div className="flex justify-between items-center mt-1">
                      <span className="text-lg font-extrabold text-ink tabular-nums">{t.active_users_count} / {t.user_seat_limit}</span>
                      <button type="button" onClick={() => handleOpenEditSeats(t)} className="border-0 bg-transparent text-blue-600 dark:text-blue-400 text-xs font-bold cursor-pointer underline p-0">Edit Seats</button>
                    </div>
                  </div>

                  <div className="px-3.5 py-3 rounded-lg bg-raised border border-solid border-line">
                    <div className="text-[11px] font-bold text-muted uppercase tracking-wide">Validity &amp; Expiry (IST)</div>
                    <div className="flex justify-between items-center mt-1">
                      <span className={`text-base font-extrabold tabular-nums ${t.is_master_hq ? 'text-emerald-600 dark:text-emerald-400' : sub?.is_expired ? 'text-red-600 dark:text-red-400' : 'text-ink'}`}>
                        {t.is_master_hq || sub?.never_expires ? 'Lifetime HQ' : expiryFormatted}
                      </span>
                      {!t.is_master_hq && (
                        <button type="button" onClick={() => handleOpenEditValidity(t)} className="border-0 bg-transparent text-accent text-xs font-bold cursor-pointer underline p-0">Edit Date</button>
                      )}
                    </div>
                    {!t.is_master_hq && sub?.billing_cycle && (
                      <div className="text-[11.5px] text-muted mt-0.5 tabular-nums">
                        {sub.days_remaining > 0 ? `${sub.days_remaining} days left` : 'Expired'} • {sub.billing_cycle}
                      </div>
                    )}
                  </div>

                  <div className="px-3.5 py-3 rounded-lg bg-raised border border-solid border-line">
                    <div className="text-[11px] font-bold text-muted uppercase tracking-wide">Calling &amp; SMTP Quotas</div>
                    <div className="flex justify-between items-center mt-1 gap-2">
                      <span className="text-sm font-extrabold text-sky-700 dark:text-sky-300 tabular-nums">
                        📞 {t.calling_seats_limit || 5} ({isByoc ? 'BYOC' : 'Managed'})
                      </span>
                      <span className="text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-500/15 px-1.5 py-0.5 rounded tabular-nums">
                        📧 {t.is_master_hq ? '999' : (t.smtp_accounts_limit || 1)}
                      </span>
                    </div>
                  </div>

                  <div className={`px-3.5 py-3 rounded-lg border border-solid ${overLimitMods.length > 0 ? 'bg-red-500/10 border-red-500/30' : 'bg-raised border-line'}`}>
                    <div className="text-[11px] font-bold text-muted uppercase tracking-wide">Modules &amp; Pending PI</div>
                    <div className="flex justify-between items-center mt-1 gap-2">
                      <span className="text-base font-extrabold text-indigo-700 dark:text-indigo-300 tabular-nums">{billableDetails.length || (t.entitlements || []).length} Modules</span>
                      <span className={`text-xs font-bold tabular-nums ${overLimitMods.length > 0 ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}`}>
                        {overLimitMods.length > 0 ? `⚠️ ${overLimitMods.length} Over` : `${(t.pending_requests || []).length} Pending`}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Inside-Tenant 5 Clean Sub-Tabs */}
                <div className="flex gap-1.5 flex-wrap border-0 border-b border-solid border-line pb-2.5">
                  {[
                    { id: 'overview', label: '📊 Overview & Branches' },
                    { id: 'modules', label: `📦 Modules & Usage (${billableDetails.length || (t.entitlements || []).length})` },
                    { id: 'telephony', label: '📞 Telephony & SMTP' },
                    { id: 'invoices', label: `🧾 Invoices & Ledger (${tenantInvoices.length})` },
                    { id: 'users', label: `👥 Users & Login (${t.active_users_count})` }
                  ].map(st => {
                    const isAct = activeCockpitTab === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => {
                          setCockpitSubTab(st.id);
                          if (activeTab === 'modules' || activeTab === 'telephony') handleTabSwitch('tenants');
                          if (st.id === 'users') loadCockpitUsers(t.id);
                        }}
                        className={`px-3.5 py-2 rounded-lg border border-solid text-xs font-bold cursor-pointer transition-colors ${
                          isAct
                            ? 'border-accent bg-accent text-white'
                            : 'border-line-strong bg-surface text-ink hover:bg-raised'
                        }`}
                      >
                        {st.label}
                      </button>
                    );
                  })}
                </div>

                {/* SUB-TAB 1: OVERVIEW & BRANCHES */}
                {activeCockpitTab === 'overview' && (
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-4">
                    <div className="p-4 rounded-xl border border-solid border-line bg-surface">
                      <div className="text-[13px] font-extrabold text-ink mb-2.5 tabular-nums">
                        🏢 Registered Branches ({(t.branches || []).length})
                      </div>
                      {(t.branches || []).length === 0 ? (
                        <div className="text-[13px] text-muted">No separate branches configured.</div>
                      ) : (
                        <div className="flex flex-col gap-1.5 max-h-[240px] overflow-y-auto">
                          {t.branches.map((b, i) => (
                            <div key={b} className="text-xs px-2.5 py-1.5 rounded-md bg-raised border border-solid border-line font-semibold text-ink tabular-nums">
                              {i + 1}. {b}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="p-4 rounded-xl border border-solid border-line bg-surface">
                      <div className="flex justify-between items-center mb-2.5 gap-2 flex-wrap">
                        <span className="text-[13px] font-extrabold text-ink tabular-nums">
                          ⏳ Pending Requests &amp; Proforma Bills ({(t.pending_requests || []).length})
                        </span>
                        <button type="button" onClick={() => setCockpitSubTab('invoices')} className="border-0 bg-transparent text-accent text-xs font-bold cursor-pointer underline p-0">
                          Open All Invoices →
                        </button>
                      </div>
                      {(t.pending_requests || []).length === 0 ? (
                        <div className="text-[13px] text-muted p-4 text-center bg-raised rounded-lg">
                          No pending proforma requests for {t.name}.
                        </div>
                      ) : (
                        <div className="flex flex-col gap-2">
                          {t.pending_requests.map(req => {
                            const matchedInv = tenantInvoices.find(i => i.invoice_number === req.invoice_number);
                            return (
                              <div key={req.invoice_number} className="p-2.5 rounded-lg bg-amber-500/10 border border-solid border-amber-500/25 flex justify-between items-center gap-2 flex-wrap">
                                <div>
                                  <div className="text-xs font-extrabold text-amber-800 dark:text-amber-300 font-mono tabular-nums">{req.invoice_number}</div>
                                  <div className="text-xs text-amber-700 dark:text-amber-200">{req.description || req.category}</div>
                                  <div className="text-xs font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">₹{Number(req.total_payable || req.amount || 0).toLocaleString('en-IN')}</div>
                                </div>
                                {matchedInv && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActiveInvoiceData(matchedInv);
                                      setInvoiceTenant(t);
                                      setInvoiceType('proforma');
                                      setInvoiceGstMode(matchedInv.gst_type || (matchedInv.tax_amount === 0 ? 'NON_GST' : 'IGST'));
                                      setPayAmount(matchedInv.amount ?? 0);
                                      setPayMonths(matchedInv.months_added || 12);
                                      setPayUtr('');
                                    }}
                                    className="px-3 py-1.5 rounded-md border-0 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer transition-colors"
                                  >
                                    Record Payment
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* SUB-TAB 2: MODULES & PER-MODULE USAGE */}
                {activeCockpitTab === 'modules' && (
                  <div>
                    <div className="flex justify-between items-center flex-wrap gap-2 mb-3.5">
                      <span className="text-[13px] text-muted">
                        Showing all licensed business modules, monthly rate/user, and live Staff + Admin usage for <strong className="text-ink">{t.name}</strong>.
                      </span>
                      <button
                        type="button"
                        onClick={() => handleOpenModulesModal(t)}
                        className="crm-saas-btn-primary px-3.5 py-2 text-xs font-bold border-0 cursor-pointer"
                      >
                        ⚙️ Manage Modules &amp; Custom Seats
                      </button>
                    </div>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,250px),1fr))] gap-2.5">
                      {allDetails.length > 0 ? allDetails.map(det => {
                        const usedSeats = Number(det.used_seats ?? 0);
                        const licensedSeats = Number(det.licensed_seats || 0);
                        const pct = licensedSeats > 0 ? Math.min(100, Math.round((usedSeats / licensedSeats) * 100)) : 0;
                        const isOver = !det.included_in_combo && licensedSeats > 0 && usedSeats > licensedSeats;
                        return (
                          <div
                            key={det.module_key}
                            className={`px-3.5 py-3 rounded-lg border border-solid flex flex-col gap-1.5 ${
                              det.included_in_combo
                                ? 'bg-raised border-line'
                                : isOver
                                  ? 'bg-red-500/10 border-red-500/30'
                                  : 'bg-surface border-line-strong'
                            }`}
                          >
                            <div className="flex justify-between items-start gap-1.5">
                              <span className="font-bold text-xs text-ink">{det.display_name}</span>
                              <span
                                className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full whitespace-nowrap tabular-nums ${
                                  det.included_in_combo
                                    ? 'bg-slate-500/15 text-slate-700 dark:text-slate-300'
                                    : isOver
                                      ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                      : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                                }`}
                              >
                                {det.included_in_combo ? `Combo (${usedSeats}u)` : `${usedSeats}/${licensedSeats}u`}
                              </span>
                            </div>
                            {!det.included_in_combo && (
                              <div className="h-[5px] w-full bg-raised rounded-full overflow-hidden">
                                <div className={`h-full ${isOver ? 'bg-red-600' : 'bg-accent'}`} style={{ width: `${pct}%` }} />
                              </div>
                            )}
                            <div className="flex justify-between text-[11.5px] text-muted tabular-nums">
                              <span>{det.staff_used_seats ?? 0} Staff • {det.admin_used_seats ?? 0} Admin</span>
                              <span className="font-bold text-ink">₹{det.monthly_rate_per_user}/u/mo</span>
                            </div>
                          </div>
                        );
                      }) : (
                        <div className="text-[13px] text-muted">No modules enabled yet. Click &quot;Manage Modules&quot; above.</div>
                      )}
                    </div>
                  </div>
                )}

                {/* SUB-TAB 3: TELEPHONY & SMTP */}
                {activeCockpitTab === 'telephony' && (
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4">
                    <div className="p-4 rounded-xl border border-solid border-sky-500/30 bg-sky-500/10">
                      <div className="flex justify-between items-center mb-3 gap-2 flex-wrap">
                        <span className="font-extrabold text-sky-700 dark:text-sky-300 text-sm">📞 Cloud Calling &amp; Plivo Config</span>
                        <button type="button" onClick={() => handleOpenTelephonyModal(t)} className="px-3 py-1.5 rounded-lg border-0 bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold cursor-pointer transition-colors">
                          Configure Telephony
                        </button>
                      </div>
                      <div className="flex flex-col gap-1.5 text-[13px] text-ink">
                        <div>Mode: <strong>{isByoc ? 'BYOC (Client Own Plivo)' : 'Managed Pool'}</strong></div>
                        <div className="tabular-nums">Calling Seat Limit: <strong>{t.calling_seats_limit || 5} Seats</strong></div>
                        <div>Caller ID / From Number: <strong className="font-mono tabular-nums">{tel.from_number || '—'}</strong></div>
                        <div>Default Forward: <strong className="font-mono tabular-nums">{tel.default_forward || '—'}</strong></div>
                        <div>Custom Auth Credentials: <strong>{tel.has_custom_token ? 'Configured' : 'Using Platform Default'}</strong></div>
                      </div>
                    </div>

                    <div className="p-4 rounded-xl border border-solid border-amber-500/30 bg-amber-500/10">
                      <div className="flex justify-between items-center mb-3 gap-2 flex-wrap">
                        <span className="font-extrabold text-amber-800 dark:text-amber-300 text-sm">📧 Email &amp; SMTP Server Quota</span>
                        <button type="button" onClick={() => handleOpenModulesModal(t)} className="px-3 py-1.5 rounded-lg border-0 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer transition-colors">
                          Edit SMTP Limit
                        </button>
                      </div>
                      <div className="text-2xl font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">
                        {t.is_master_hq ? '999 (Unlimited)' : `${t.smtp_accounts_limit || 1} Account(s)`}
                      </div>
                      <div className="text-xs text-amber-800/80 dark:text-amber-200/80 mt-1.5">
                        Maximum outgoing SMTP profiles allowed inside {t.name}&apos;s Email Settings.
                      </div>
                    </div>
                  </div>
                )}

                {/* SUB-TAB 4: TENANT INVOICES & LEDGER */}
                {activeCockpitTab === 'invoices' && (
                  <div>
                    <div className="flex justify-between items-center flex-wrap gap-2 mb-3">
                      <div className="flex gap-1.5 flex-wrap">
                        {['ALL', 'PAID', 'PENDING', 'VOID'].map(st => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => setCockpitInvoiceFilter(st)}
                            className={`px-3 py-1.5 rounded-lg border border-solid text-xs font-bold cursor-pointer transition-colors ${
                              cockpitInvoiceFilter === st
                                ? 'border-accent bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                                : 'border-line-strong bg-surface text-muted hover:text-ink'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpenInvoice(t, sub?.status === 'ACTIVE' ? 'tax_invoice' : 'proforma')}
                        className="px-3.5 py-1.5 rounded-lg border-0 bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold cursor-pointer transition-colors"
                      >
                        + Create Proforma / Tax Invoice
                      </button>
                    </div>

                    <SaasDataTable id={`cockpit-inv-${t.id}`} key={t.id + cockpitInvoiceFilter} label="Workspace invoices">
                      <table className="w-full border-collapse text-[13px]">
                        <thead>
                          <tr className="bg-raised border-0 border-b border-solid border-line text-left text-muted">
                            <th className="p-2.5 w-[165px]">Invoice #</th>
                            <th className="p-2.5 w-[260px]">Description</th>
                            <th className="p-2.5 w-[110px] text-right">Total</th>
                            <th className="p-2.5 w-[100px] text-center">Status</th>
                            <th className="p-2.5 w-[195px] text-center">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredTenantInvoices.length === 0 ? (
                            <tr><td colSpan={5} className="p-6 text-center text-muted">No invoices match this filter for {t.name}.</td></tr>
                          ) : filteredTenantInvoices.map((inv, idx) => {
                            const statusUpper = String(inv.status || '').toUpperCase();
                            const isPaid = statusUpper === 'PAID';
                            const isVoid = statusUpper === 'VOID' || statusUpper === 'CANCELLED';
                            const isLog = ['TRIAL_LOG', 'LOGGED', 'COMPLETED'].includes(statusUpper) || inv.category === 'SEAT_REDUCTION';
                            return (
                              <tr key={inv.invoice_number || idx} className={`border-0 border-b border-solid border-line ${isVoid ? 'opacity-65' : ''}`}>
                                <td className="p-2.5">
                                  <div className="font-bold font-mono text-ink tabular-nums">{inv.invoice_number}</div>
                                  <div className="text-[11px] text-muted tabular-nums">
                                    {inv.created_at ? new Date(inv.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
                                  </div>
                                </td>
                                <td className="p-2.5 text-ink">{inv.description || inv.category}</td>
                                <td className="p-2.5 text-right font-extrabold text-ink tabular-nums">₹{Number(inv.total_payable || inv.amount || 0).toLocaleString('en-IN')}</td>
                                <td className="p-2.5 text-center">
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                                      isVoid
                                        ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                        : isPaid
                                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                          : isLog
                                            ? 'bg-slate-500/15 text-slate-700 dark:text-slate-300'
                                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                    }`}
                                  >
                                    {statusUpper}
                                  </span>
                                </td>
                                <td className="p-2.5 text-center">
                                  <div className="inline-flex gap-1.5 flex-wrap justify-center">
                                    {!isLog && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setActiveInvoiceData(inv);
                                          setInvoiceTenant(t);
                                          setInvoiceType(inv.invoice_type || (isPaid ? 'tax_invoice' : 'proforma'));
                                          setInvoiceGstMode(inv.gst_type || (inv.tax_amount === 0 ? 'NON_GST' : 'IGST'));
                                          setPayAmount(inv.amount ?? 0);
                                          setPayMonths(inv.months_added || 12);
                                          setPayUtr('');
                                        }}
                                        className="crm-saas-btn-secondary px-2 py-1 text-accent text-xs font-bold border border-solid border-line-strong cursor-pointer"
                                      >
                                        View / Print
                                      </button>
                                    )}
                                    {!isVoid && !isLog && (
                                      <button
                                        type="button"
                                        onClick={() => handleShareWhatsApp(inv, t)}
                                        className="px-2 py-1 rounded-md border border-solid border-emerald-500/35 bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-bold cursor-pointer transition-colors"
                                        title="Share on WhatsApp"
                                      >
                                        WA
                                      </button>
                                    )}
                                    {statusUpper === 'PENDING' && (
                                      <button
                                        type="button"
                                        onClick={() => handleCancelMasterProforma(inv.tenant_id, inv.invoice_number)}
                                        className="px-2 py-1 rounded-md border border-solid border-red-500/35 bg-red-500/12 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-bold cursor-pointer transition-colors"
                                      >
                                        Cancel
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </SaasDataTable>
                  </div>
                )}

                {/* SUB-TAB 5: USERS & IMPERSONATION */}
                {activeCockpitTab === 'users' && (
                  <div>
                    <div className="flex justify-between items-center flex-wrap gap-2 mb-3">
                      <div className="relative w-full sm:w-auto sm:flex-[1_1_240px] sm:max-w-[340px]">
                        <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                        <input
                          type="text"
                          value={cockpitUserSearch}
                          onChange={(e) => setCockpitUserSearch(e.target.value)}
                          placeholder={`Search users in ${t.name}...`}
                          className="crm-saas-input w-full py-1.5 pr-3 pl-8 text-xs border border-solid border-line-strong"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => loadCockpitUsers(t.id, true)}
                        disabled={cockpitUsersLoading}
                        className="crm-saas-btn-secondary px-3.5 py-1.5 text-xs font-bold border border-solid border-line-strong cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <RefreshCw size={13} className={cockpitUsersLoading ? 'spin' : ''} /> Refresh Users
                      </button>
                    </div>

                    {cockpitUsersLoading && !cockpitUsersMap[t.id] ? (
                      <div className="p-8 text-center text-muted text-sm">Loading workspace users...</div>
                    ) : (() => {
                      const combined = [
                        ...(cachedUsers.active || []).map(u => ({ ...u, _held: false })),
                        ...(cachedUsers.held || []).map(u => ({ ...u, _held: true }))
                      ];
                      const q = cockpitUserSearch.trim().toLowerCase();
                      const filteredU = q
                        ? combined.filter(u =>
                            String(u.emp_name || '').toLowerCase().includes(q) ||
                            String(u.email || u.emp_official_mail_id || '').toLowerCase().includes(q) ||
                            String(u.role || '').toLowerCase().includes(q) ||
                            String(u.emp_id || '').toLowerCase().includes(q)
                          )
                        : combined;

                      return (
                        <SaasDataTable id={`cockpit-users-${t.id}`} key={t.id + cockpitUserSearch} label="Workspace users">
                          <table className="w-full border-collapse text-[13px]">
                            <thead>
                              <tr className="bg-raised border-0 border-b border-solid border-line text-left text-muted">
                                <th className="p-2.5 w-[200px]">Employee</th>
                                <th className="p-2.5 w-[220px]">Email / ID</th>
                                <th className="p-2.5 w-[110px]">Role</th>
                                <th className="p-2.5 w-[100px]">Status</th>
                                <th className="p-2.5 w-[150px] text-right">Impersonate</th>
                              </tr>
                            </thead>
                            <tbody>
                              {filteredU.length === 0 ? (
                                <tr><td colSpan={5} className="p-6 text-center text-muted">No users found for this workspace.</td></tr>
                              ) : filteredU.map(u => (
                                <tr key={u.user_id} className="border-0 border-b border-solid border-line">
                                  <td className="p-2.5 font-bold text-ink">{u.emp_name || 'Staff Member'}</td>
                                  <td className="p-2.5 text-muted">
                                    {u.emp_official_mail_id || u.email || '—'}{u.emp_id ? ` (${u.emp_id})` : ''}
                                  </td>
                                  <td className="p-2.5 capitalize text-ink">{u.role || 'staff'}</td>
                                  <td className="p-2.5">
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                        u._held
                                          ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                      }`}
                                    >
                                      {u._held ? (u.emp_status || 'On Hold') : 'Active'}
                                    </span>
                                  </td>
                                  <td className="p-2.5 text-right">
                                    <button
                                      type="button"
                                      onClick={() => handleLaunchImpersonation(u)}
                                      disabled={launchingUserId === u.user_id}
                                      className="crm-saas-btn-primary px-2.5 py-1 text-xs font-bold border-0 cursor-pointer"
                                    >
                                      {launchingUserId === u.user_id ? 'Opening...' : 'Login in New Tab'}
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </SaasDataTable>
                      );
                    })()}
                  </div>
                )}
              </div>
            );
          })()}

          {/* MODE B: ALL WORKSPACES DIRECTORY TABLE (Click any row -> Open 360° Kundli) */}
          {workspaceMode === 'directory' && (() => {
            const dq = directorySearch.trim().toLowerCase();
            const filteredDirectoryTenants = displayedTenants.filter(item => {
              const st = String(item.status || '').toUpperCase();
              if (workspaceSubTab === 'active') {
                if (directoryStatusFilter === 'ACTIVE' && st !== 'ACTIVE') return false;
                if (directoryStatusFilter === 'TRIAL' && st !== 'TRIAL') return false;
                if (directoryStatusFilter === 'EXPIRING' && st !== 'EXPIRING_SOON' && st !== 'EXPIRING SOON' && !item.subscription?.is_expiring_soon) return false;
                if (directoryStatusFilter === 'EXPIRED' && st !== 'EXPIRED' && !item.subscription?.is_expired) return false;
              }
              if (!dq) return true;
              return (
                String(item.name || '').toLowerCase().includes(dq) ||
                String(item.tenant_code || '').toLowerCase().includes(dq) ||
                String(item.primary_contact_email || '').toLowerCase().includes(dq)
              );
            });
            return (
        <div className="crm-saas-card min-w-0 p-4 sm:p-5">
          <div className="mb-3">
            <h2 className="m-0 text-lg font-bold text-ink">All Client Workspaces Directory</h2>
            <p className="m-0 mt-0.5 text-muted text-[13px]">
              Click &quot;Open 360°&quot; on any workspace to inspect its complete Modules, Telephony, Users &amp; Invoices.
            </p>
          </div>
          <UniversalFilterBar
            variant="embedded"
            className="mb-3.5"
            searchValue={directorySearch}
            onSearchChange={setDirectorySearch}
            searchPlaceholder="Search workspace, code, email..."
            searchAriaLabel="Search client workspaces"
            filters={
              workspaceSubTab === 'active' ? (
                <select
                  aria-label="Filter workspaces by status"
                  value={directoryStatusFilter}
                  onChange={(e) => setDirectoryStatusFilter(e.target.value)}
                  className={`${UFB_SELECT_CLASS} font-semibold`}
                >
                  <option value="ALL">All Status</option>
                  <option value="ACTIVE">Active</option>
                  <option value="TRIAL">Trial</option>
                  <option value="EXPIRING">Expiring</option>
                  <option value="EXPIRED">Expired</option>
                </select>
              ) : null
            }
            activeFilterCount={workspaceSubTab === 'active' && directoryStatusFilter !== 'ALL' ? 1 : 0}
            onReset={() => {
              setDirectorySearch('');
              setDirectoryStatusFilter('ALL');
            }}
          />

          {/* Sub-tab switcher */}
          <div className="flex gap-2 mb-4 border-0 border-b border-solid border-line pb-3 flex-wrap items-center">
            <button
              type="button"
              onClick={() => setWorkspaceSubTab('active')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border-0 cursor-pointer font-semibold text-[13.5px] tabular-nums transition-colors ${
                workspaceSubTab === 'active'
                  ? 'bg-blue-600 text-white'
                  : 'bg-raised text-muted hover:text-ink'
              }`}
            >
              <Building size={15} /> Active Workspaces ({activeTenants.length})
            </button>

            <button
              type="button"
              onClick={() => setWorkspaceSubTab('draft')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border-0 cursor-pointer font-semibold text-[13.5px] tabular-nums transition-colors ${
                workspaceSubTab === 'draft'
                  ? 'bg-slate-600 text-white'
                  : 'bg-raised text-muted hover:text-ink'
              }`}
            >
              <FolderClock size={15} /> 📝 Drafts ({draftTenants.length})
            </button>

            <button
              type="button"
              onClick={() => setWorkspaceSubTab('deleted')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border-0 cursor-pointer font-semibold text-[13.5px] tabular-nums transition-colors ${
                workspaceSubTab === 'deleted'
                  ? 'bg-red-700 text-white'
                  : 'bg-raised text-muted hover:text-ink'
              }`}
            >
              <Trash2 size={15} /> 🗑️ Deleted Archive (90-Day Retention) ({deletedTenants.length})
            </button>
          </div>

          <div className="overflow-x-auto">
            <SaasDataTable id="tenants-v3" label="Client workspaces" key={`${workspaceSubTab}:${directorySearch}:${directoryStatusFilter}`}><table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-0 border-b border-solid border-line text-left text-muted">
                  <th className="px-3.5 py-3 w-[280px]">Company / Workspace</th>
                  <th className="px-3.5 py-3 w-[115px]">Status</th>
                  <th className="px-3.5 py-3 w-[120px]">User Seats</th>
                  <th className="px-3.5 py-3 w-[190px]">Expiry Date (IST)</th>
                  <th className="px-3.5 py-3 w-[325px]">
                    {workspaceSubTab === 'deleted' ? 'Archive Management' : 'Workspace Actions'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredDirectoryTenants.map(t => {
                  const isDefault = t.id === '00000000-0000-0000-0000-000000000001';
                  const sub = t.subscription;
                  const expiryFormatted = sub?.valid_until
                    ? new Date(sub.valid_until).toLocaleDateString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric'
                      })
                    : 'N/A';

                  return (
                    <tr key={t.id} className="border-0 border-b border-solid border-line hover:bg-raised transition-colors">
                      <td className="px-3.5 py-3 align-middle">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm text-ink">{t.name}</span>
                          <span className="text-[11px] bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 px-1.5 py-0.5 rounded font-bold font-mono border border-solid border-indigo-500/25 tabular-nums">
                            {t.tenant_code || 'TNT00001'}
                          </span>
                        </div>
                        {t.primary_contact_email && (
                          <div className="text-xs text-accent mt-0.5 font-medium">
                            {t.primary_contact_email}
                          </div>
                        )}
                        {t.branches && t.branches.length > 0 && (
                          <div className="flex gap-1 mt-1 flex-wrap">
                            {t.branches.slice(0, 2).map(b => (
                              <span key={b} className="text-[11px] bg-raised text-ink px-1.5 py-0.5 rounded font-semibold border border-solid border-line-strong max-w-[210px] overflow-hidden text-ellipsis whitespace-nowrap" title={b}>
                                🏢 {b}
                              </span>
                            ))}
                            {t.branches.length > 2 && (
                              <span
                                title={t.branches.join('\n')}
                                className="text-[11px] bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 px-1.5 py-0.5 rounded font-bold border border-solid border-indigo-500/25 tabular-nums"
                              >
                                +{t.branches.length - 2} branches
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="px-3.5 py-3 align-middle">
                        {(() => {
                          const status = t.status || (sub?.is_expired ? 'EXPIRED' : (sub?.is_expiring_soon ? 'EXPIRING SOON' : 'ACTIVE'));
                          let badgeCls = 'bg-blue-500/15 text-blue-700 dark:text-blue-300';
                          let label = status;

                          if (status === 'TRIAL') {
                            badgeCls = 'bg-amber-500/15 text-amber-700 dark:text-amber-300';
                            label = '🎁 TRIAL';
                          } else if (status === 'DRAFT') {
                            badgeCls = 'bg-slate-500/15 text-slate-700 dark:text-slate-300';
                            label = '📝 DRAFT';
                          } else if (status === 'DELETED') {
                            badgeCls = 'bg-red-500/15 text-red-700 dark:text-red-300';
                            label = '🗑️ DELETED';
                          } else if (status === 'EXPIRED' || sub?.is_expired) {
                            badgeCls = 'bg-red-500/15 text-red-700 dark:text-red-300';
                            label = 'EXPIRED';
                          } else if (status === 'EXPIRING SOON' || sub?.is_expiring_soon) {
                            badgeCls = 'bg-amber-500/15 text-amber-700 dark:text-amber-300';
                            label = 'EXPIRING';
                          } else {
                            badgeCls = 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
                            label = 'ACTIVE';
                          }

                          return (
                            <span className={`text-[11.5px] font-bold px-2.5 py-1 rounded-xl inline-block whitespace-nowrap ${badgeCls}`}>
                              {label}
                            </span>
                          );
                        })()}
                      </td>

                      <td className="px-3.5 py-3 align-middle whitespace-nowrap">
                        <div className="text-[13.5px] text-ink tabular-nums">
                          <strong>{t.active_users_count}</strong> / {t.user_seat_limit}
                        </div>
                        <button
                          onClick={() => handleOpenEditSeats(t)}
                          className="mt-0.5 p-0 border-0 bg-transparent text-blue-600 dark:text-blue-400 cursor-pointer text-xs font-semibold underline"
                        >
                          Edit Seats
                        </button>
                      </td>

                      <td className="px-3.5 py-3 text-[13px] align-middle">
                        {t.is_master_hq || sub?.never_expires ? (
                          <div className="flex flex-col gap-0.5">
                            <span className="font-bold text-emerald-600 dark:text-emerald-400">Lifetime (Master HQ)</span>
                            <span className="text-[11.5px] text-emerald-700 dark:text-emerald-300 font-semibold">Never Expires</span>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold whitespace-nowrap text-ink tabular-nums">{expiryFormatted}</span>
                              <button
                                type="button"
                                onClick={() => handleOpenEditValidity(t)}
                                className="px-1.5 py-0.5 rounded border border-solid border-indigo-500/30 bg-indigo-500/12 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 cursor-pointer text-[11px] font-semibold inline-flex items-center gap-0.5 whitespace-nowrap transition-colors"
                                title="Edit exact validity date"
                              >
                                <Edit3 size={10} /> Edit
                              </button>
                            </div>
                            {sub && sub.days_remaining != null && (
                              <div className={`text-[11.5px] mt-0.5 tabular-nums ${sub.days_remaining <= 7 ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-muted'}`}>
                                {sub.days_remaining > 0 ? `${sub.days_remaining} days left` : 'Expired'}
                                {sub?.billing_cycle ? ` • ${sub.billing_cycle}` : ''}
                              </div>
                            )}
                          </>
                        )}
                      </td>

                      <td className="px-3.5 py-3 align-middle">
                        <div className="flex gap-1.5 flex-wrap items-center">
                          {workspaceSubTab === 'deleted' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleRestore(t)}
                                className="px-2.5 py-1.5 rounded-md border border-solid border-emerald-500/40 bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs cursor-pointer font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                              >
                                <RotateCcw size={12} /> Restore
                              </button>

                              <button
                                type="button"
                                onClick={() => setPermanentDeleteConfirmTenant(t)}
                                className="px-2.5 py-1.5 rounded-md border border-solid border-red-500/50 bg-red-500/12 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs cursor-pointer font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                              >
                                <Trash2 size={12} /> Permanent Delete
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => openTenantKundli(t, 'overview')}
                                className="px-3 py-1.5 rounded-md border border-solid border-accent/50 bg-indigo-500/12 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-xs cursor-pointer font-extrabold whitespace-nowrap transition-colors"
                              >
                                Open 360° →
                              </button>

                              <button
                                type="button"
                                onClick={() => handleOpenImpersonateWorkspace(t)}
                                className="px-2.5 py-1.5 rounded-md border border-solid border-emerald-500/40 bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs cursor-pointer font-bold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                              >
                                <LogIn size={12} /> Login
                              </button>

                              <button
                                onClick={() => handleOpenInvoice(t, sub?.status === 'ACTIVE' ? 'tax_invoice' : 'proforma')}
                                className="px-2.5 py-1.5 rounded-md border border-solid border-purple-500/40 bg-purple-500/12 hover:bg-purple-500/20 text-purple-700 dark:text-purple-300 text-xs cursor-pointer font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                              >
                                <FileText size={12} /> Invoice
                              </button>

                              {!isDefault && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteConfirmTenant(t)}
                                  className="px-2 py-1.5 rounded-md border border-solid border-red-500/35 bg-red-500/12 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs cursor-pointer font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                                  title="Move to Deleted Archive (90-Day Safe Retention)"
                                >
                                  <Trash2 size={12} />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}

                {filteredDirectoryTenants.length === 0 && (
                  <tr>
                    <td colSpan={5} className="p-10 text-center text-muted">
                      {workspaceSubTab === 'deleted'
                        ? 'No workspaces in Deleted Archive.'
                        : workspaceSubTab === 'draft'
                          ? 'No draft workspaces found. Save client onboarding as draft to see them here.'
                          : 'No workspaces match your search or status filter.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table></SaasDataTable>
          </div>
        </div>
            );
          })()}
        </div>
        );
      })()}

      {/* TAB 3: MASTER BILLING & INVOICES */}
      {activeTab === 'billing' && (
        <div>
          {/* Cashfree Payment Gateway & Webhook Setup Card */}
          {(() => {
            const cfg = cfDashboard.configStatus;
            const webhookUrl = typeof window !== 'undefined'
              ? `${window.location.origin}/api/payments/cashfree/webhook`
              : 'https://app.supujacreations.com/api/payments/cashfree/webhook';
            const reviewCount = cfDashboard.orders.filter(o => o.status === 'NEEDS_MANUAL_REVIEW').length;
            const paidCount = cfDashboard.orders.filter(o => o.status === 'PAID').length;
            return (
              <div className={`crm-saas-card min-w-0 ${styles.compact} px-4 py-4 mb-5 border border-solid bg-raised ${reviewCount > 0 ? 'border-amber-500/50' : 'border-indigo-500/25'}`}>
                <div className="flex justify-between items-center flex-wrap gap-3">
                  <div>
                    <div className="text-[15px] font-extrabold text-ink flex items-center gap-2 flex-wrap">
                      <CreditCard size={17} className="text-blue-600 dark:text-blue-400 shrink-0" />
                      Cashfree Payment Gateway (PG API {cfg?.apiVersion || '2026-01-01'})
                      <span className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full ${cfg?.env === 'PRODUCTION' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}`}>
                        {cfg?.env || 'SANDBOX'}
                      </span>
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${cfg?.configured ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-red-500/15 text-red-700 dark:text-red-300'}`}>
                        {cfg?.configured ? 'Keys Ready' : 'Env Keys Missing'}
                      </span>
                      {reviewCount > 0 && (
                        <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-amber-500 text-white tabular-nums">
                          {reviewCount} Needs Review
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-muted mt-1 flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1">
                        <Link2 size={12} /> Webhook URL:
                      </span>
                      <code className="bg-surface border border-solid border-line-strong rounded-md px-2 py-0.5 text-[11.5px] text-blue-700 dark:text-blue-300">
                        {webhookUrl}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            navigator.clipboard?.writeText(webhookUrl);
                            setCopiedWebhookUrl(true);
                            setTimeout(() => setCopiedWebhookUrl(false), 2000);
                          } catch { /* ignore */ }
                        }}
                        className="crm-saas-btn-secondary inline-flex items-center gap-1 px-2 py-0.5 text-ink text-[11.5px] font-bold border border-solid border-line-strong cursor-pointer"
                      >
                        {copiedWebhookUrl ? <CheckCircle2 size={12} className="text-emerald-600 dark:text-emerald-400" /> : <Copy size={12} />}
                        {copiedWebhookUrl ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <div className="text-[11.5px] text-muted mt-1">
                      Events: <code>PAYMENT_SUCCESS_WEBHOOK</code>, <code>PAYMENT_FAILED_WEBHOOK</code>, <code>PAYMENT_USER_DROPPED_WEBHOOK</code>
                      {' • '}APP_ID: {cfg?.hasAppId ? '✅' : '❌'} {' • '}SECRET_KEY: {cfg?.hasSecretKey ? '✅' : '❌'}
                      {cfDashboard.migrationPending && <span className="text-amber-700 dark:text-amber-300 font-bold"> • Apply migration 76 in Supabase</span>}
                    </div>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setShowCfOrders(p => !p)}
                      className={`px-3 py-1.5 rounded-lg border border-solid border-blue-600 text-xs font-bold cursor-pointer tabular-nums transition-colors ${
                        showCfOrders ? 'bg-blue-600 text-white' : 'bg-surface text-blue-700 dark:text-blue-300 hover:bg-blue-500/10'
                      }`}
                    >
                      {showCfOrders ? 'Hide' : 'View'} Gateway Logs ({cfDashboard.orders.length} • {paidCount} Paid)
                    </button>
                    <button
                      type="button"
                      onClick={loadCashfreeDashboard}
                      disabled={loadingCf}
                      className="crm-saas-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-ink text-xs font-semibold border border-solid border-line-strong cursor-pointer"
                    >
                      <RefreshCw size={13} className={loadingCf ? 'animate-spin' : ''} /> Refresh
                    </button>
                    {showCfOrders && <TableViewToggle view={cashfreeView} onChange={setCashfreeView} style={{ display: 'inline-flex' }} />}
                  </div>
                </div>

                {showCfOrders && (
                  <SaasDataTable id="cashfree-orders" label="Cashfree orders" view={cashfreeView} hideToggle>
                    <table className="w-full border-collapse text-xs min-w-[860px]">
                      <thead>
                        <tr className="bg-raised border-0 border-b border-solid border-line-strong text-left text-ink">
                          <th className="px-2.5 py-2">Order ID</th>
                          <th className="px-2.5 py-2">Workspace</th>
                          <th className="px-2.5 py-2">Proforma / Inv</th>
                          <th className="px-2.5 py-2 text-right">Amount</th>
                          <th className="px-2.5 py-2">UTR / CF Ref</th>
                          <th className="px-2.5 py-2">Status</th>
                          <th className="px-2.5 py-2">Webhook</th>
                          <th className="px-2.5 py-2">Created (IST)</th>
                          <th className="px-2.5 py-2">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {cfDashboard.orders.length === 0 ? (
                          <tr>
                            <td colSpan={9} className="p-5 text-center text-muted">
                              No Cashfree gateway orders recorded yet.
                            </td>
                          </tr>
                        ) : (
                          cfDashboard.orders.map(o => (
                            <tr key={o.id} className="border-0 border-b border-solid border-line">
                              <td className="px-2.5 py-2 font-mono font-bold text-ink tabular-nums">{o.merchant_order_id}</td>
                              <td className="px-2.5 py-2 text-ink">{o.tenant_name} <span className="text-muted">({o.tenant_code})</span></td>
                              <td className="px-2.5 py-2 font-mono tabular-nums">
                                <div className="text-ink">{o.source_invoice_number}</div>
                                {o.paid_invoice_number && <div className="text-emerald-600 dark:text-emerald-400 font-bold">→ {o.paid_invoice_number}</div>}
                              </td>
                              <td className="px-2.5 py-2 text-right font-bold text-ink tabular-nums">₹{Number(o.amount || 0).toLocaleString('en-IN')}</td>
                              <td className="px-2.5 py-2 font-mono tabular-nums text-ink">
                                {o.bank_reference || o.cf_payment_id || '—'}
                                {o.payment_method && <div className="text-[11px] text-muted font-sans">{o.payment_method}</div>}
                              </td>
                              <td className="px-2.5 py-2">
                                <span
                                  className={`px-2 py-0.5 rounded-full font-bold text-[11px] ${
                                    o.status === 'PAID'
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                      : o.status === 'NEEDS_MANUAL_REVIEW'
                                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                        : o.status === 'FAILED'
                                          ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                          : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                                  }`}
                                >
                                  {o.status}
                                </span>
                                {o.settlement_error && <div className="text-[11px] text-red-600 dark:text-red-400 max-w-[210px]">{o.settlement_error}</div>}
                              </td>
                              <td className="px-2.5 py-2">
                                {o.webhook_verified ? <span className="text-emerald-600 dark:text-emerald-400 font-bold">✅ Verified</span> : <span className="text-muted">Pending</span>}
                              </td>
                              <td className="px-2.5 py-2 text-muted tabular-nums">{formatIstTimeShort(o.created_at)}</td>
                              <td className="px-2.5 py-2">
                                {o.status !== 'PAID' && (
                                  <button
                                    type="button"
                                    disabled={cfBusyOrderId === o.merchant_order_id}
                                    onClick={() => handleReverifyCashfree(o.merchant_order_id)}
                                    className="px-2 py-1 rounded border border-solid border-blue-500/40 bg-blue-500/12 hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 text-[11px] font-bold cursor-pointer transition-colors"
                                  >
                                    {cfBusyOrderId === o.merchant_order_id ? '...' : 'Re-verify'}
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </SaasDataTable>
                )}
              </div>
            );
          })()}

          {/* Header & Refresh */}
          <div className="flex justify-between items-center mb-5 flex-wrap gap-4">
            <div>
              <h2 className="m-0 text-lg font-bold text-ink flex items-center gap-2">
                <Receipt size={22} className="text-accent shrink-0" />
                Master Invoices &amp; Centralized Billing Ledger
              </h2>
              <p className="m-0 mt-1 text-muted text-[13.5px] tabular-nums">
                All generated Tax Invoices, Proforma Invoices, Seat Expansions, and Downgrades across all {tenants.length} client workspaces in real-time.
              </p>
            </div>

            <div className="flex gap-2 flex-wrap items-center">
              <button
                type="button"
                onClick={() => {
                  setSellerDraft({ ...sellerProfile });
                  setSellerError(null);
                  setShowSellerModal(true);
                }}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-solid border-indigo-500/30 bg-indigo-500/12 hover:bg-indigo-500/20 cursor-pointer text-[13.5px] font-bold text-indigo-700 dark:text-indigo-300 transition-colors"
                title="Configure Master Seller Company, GSTIN & Receiving Bank/UPI Details shown on all SaaS Invoices"
              >
                <CreditCard size={15} />
                Seller &amp; Bank Details
              </button>

              <button
                onClick={loadMasterInvoices}
                disabled={loadingMasterInvoices}
                className="crm-saas-btn-secondary flex items-center gap-1.5 px-4 py-2 border border-solid border-line-strong cursor-pointer text-[13.5px] font-semibold text-accent"
              >
                <RefreshCw size={15} className={loadingMasterInvoices ? 'spin' : ''} />
                {loadingMasterInvoices ? 'Refreshing...' : 'Refresh Invoices'}
              </button>
            </div>
          </div>

          {/* Master Billing KPI Stats Cards */}
          {(() => {
            const paidInvoices = masterInvoices.filter(i => i.status === 'PAID');
            const pendingInvoices = masterInvoices.filter(i => i.status === 'PENDING');
            const totalPaidRevenue = paidInvoices.reduce((acc, i) => acc + (Number(i.total_payable) || Number(i.amount) || 0), 0);
            const totalGstCollected = paidInvoices.reduce((acc, i) => acc + (Number(i.tax_amount) || 0), 0);
            const totalPendingValue = pendingInvoices.reduce((acc, i) => acc + (Number(i.total_payable) || Number(i.amount) || 0), 0);

            return (
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-4 mb-6">
                <div className={`crm-saas-card min-w-0 ${styles.compact} p-4 border-l-4 border-l-emerald-600`}>
                  <div className="text-xs text-muted font-semibold uppercase tracking-wide">Total Paid Revenue</div>
                  <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
                    ₹{totalPaidRevenue.toLocaleString('en-IN')}
                  </div>
                  <div className="text-[11.5px] text-muted mt-0.5 tabular-nums">
                    {paidInvoices.length} Paid Invoices
                  </div>
                </div>

                <div className={`crm-saas-card min-w-0 ${styles.compact} p-4 border-l-4 border-l-blue-600`}>
                  <div className="text-xs text-muted font-semibold uppercase tracking-wide">Total GST Collected</div>
                  <div className="text-2xl font-extrabold text-blue-600 dark:text-blue-400 mt-1 tabular-nums">
                    ₹{totalGstCollected.toLocaleString('en-IN')}
                  </div>
                  <div className="text-[11.5px] text-muted mt-0.5">
                    18% IGST / CGST+SGST
                  </div>
                </div>

                <div className={`crm-saas-card min-w-0 ${styles.compact} p-4 border-l-4 border-l-amber-600`}>
                  <div className="text-xs text-muted font-semibold uppercase tracking-wide">Pending Proforma Pipeline</div>
                  <div className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
                    ₹{totalPendingValue.toLocaleString('en-IN')}
                  </div>
                  <div className="text-[11.5px] text-muted mt-0.5 tabular-nums">
                    {pendingInvoices.length} Unpaid Estimates
                  </div>
                </div>

                <div className={`crm-saas-card min-w-0 ${styles.compact} p-4 border-l-4 border-l-purple-600`}>
                  <div className="text-xs text-muted font-semibold uppercase tracking-wide">Total Ledger Records</div>
                  <div className="text-2xl font-extrabold text-purple-600 dark:text-purple-400 mt-1 tabular-nums">
                    {masterInvoices.length}
                  </div>
                  <div className="text-[11.5px] text-muted mt-0.5 tabular-nums">
                    Across {tenants.length} Workspaces
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Search & Filter Bar */}
          <div className={`crm-saas-card min-w-0 ${styles.compact} p-5 mb-6`}>
            <div className="flex justify-between items-center flex-wrap gap-3 mb-4">
              <div className="relative flex-1 min-w-0 w-full sm:w-auto sm:min-w-[260px]">
                <Search size={16} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search by Client Name, Invoice #, or Reference..."
                  value={invoiceSearchQuery}
                  onChange={(e) => setInvoiceSearchQuery(e.target.value)}
                  className="crm-saas-input w-full py-2 pr-3 pl-9 text-[13.5px] border border-solid border-line-strong"
                />
              </div>

              {/* Status Filter Pills & View Toggle */}
              <div className="flex gap-1.5 flex-wrap items-center">
                {[
                  { id: 'ALL', label: 'All Invoices' },
                  { id: 'PAID', label: 'Paid Tax Invoices' },
                  { id: 'PENDING', label: 'Pending Proforma' },
                  { id: 'TRIAL_LOGS', label: 'Trial & Expiry Logs' },
                  { id: 'ADDON_SEATS', label: 'Seat Expansions' },
                  { id: 'SEAT_REDUCTION', label: 'Downgrades' },
                  { id: 'NON_GST', label: 'Non-GST Bills' },
                  { id: 'VOID_CANCELLED', label: 'Void / Cancelled' }
                ].map(f => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setInvoiceStatusFilter(f.id)}
                    className={`px-3 py-1.5 rounded-full border border-solid text-xs cursor-pointer transition-colors ${
                      invoiceStatusFilter === f.id
                        ? 'border-accent bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-bold'
                        : 'border-line-strong bg-surface text-muted hover:text-ink font-medium'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
                <TableViewToggle view={billingView} onChange={setBillingView} style={{ marginLeft: '0.25rem' }} />
              </div>
            </div>

            {/* Invoices Table */}
            {(() => {
              const q = (invoiceSearchQuery || '').toLowerCase().trim();
              const filteredInvoices = masterInvoices.filter(inv => {
                if (invoiceStatusFilter === 'PAID' && inv.status !== 'PAID') return false;
                if (invoiceStatusFilter === 'PENDING' && inv.status !== 'PENDING') return false;
                if (invoiceStatusFilter === 'TRIAL_LOGS' && !['TRIAL_GRANT', 'MANUAL_EXTENSION', 'VALIDITY_ADJUSTMENT'].includes(inv.category || inv.operation)) return false;
                if (invoiceStatusFilter === 'ADDON_SEATS' && inv.category !== 'ADDON_SEATS') return false;
                if (invoiceStatusFilter === 'SEAT_REDUCTION' && inv.category !== 'SEAT_REDUCTION') return false;
                if (invoiceStatusFilter === 'NON_GST' && inv.gst_type !== 'NON_GST') return false;
                if (invoiceStatusFilter === 'VOID_CANCELLED' && !['VOID', 'CANCELLED'].includes(String(inv.status || '').toUpperCase())) return false;

                if (!q) return true;
                const matchName = (inv.tenant_name || '').toLowerCase().includes(q);
                const matchCode = (inv.tenant_code || '').toLowerCase().includes(q);
                const matchInv = (inv.invoice_number || '').toLowerCase().includes(q);
                const matchDesc = (inv.description || '').toLowerCase().includes(q);
                const matchUtr = (inv.transaction_id || '').toLowerCase().includes(q);
                return matchName || matchCode || matchInv || matchDesc || matchUtr;
              });

              return (
                <div className="overflow-x-auto">
                  <SaasDataTable id="billing" label="Master invoices" key={invoiceSearchQuery+":"+invoiceStatusFilter} view={billingView} hideToggle={true}><table className="data-table w-full text-[13.5px]">
                    <thead>
                      <tr className="bg-raised border-0 border-b-2 border-solid border-line">
                        <th className="p-3 text-left">Invoice # &amp; Date</th>
                        <th className="p-3 text-left">Client Workspace</th>
                        <th className="p-3 text-left">Category &amp; Details</th>
                        <th className="p-3 text-right">Taxable Amount</th>
                        <th className="p-3 text-right">GST Tax</th>
                        <th className="p-3 text-right">Total Payable</th>
                        <th className="p-3 text-center">Status</th>
                        <th className="p-3 text-center">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredInvoices.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="text-center p-10 text-muted">
                            {loadingMasterInvoices ? 'Loading master invoices...' : 'No invoices match the selected filter or search.'}
                          </td>
                        </tr>
                      ) : (
                        filteredInvoices.map((inv, idx) => {
                          const statusUpper = String(inv.status || '').toUpperCase();
                          const isPaid = statusUpper === 'PAID';
                          const isVoid = statusUpper === 'VOID' || statusUpper === 'CANCELLED';
                          const isTrialOrLog = ['TRIAL_LOG', 'LOGGED', 'COMPLETED'].includes(statusUpper);
                          const isReduction = inv.category === 'SEAT_REDUCTION';
                          const tenantObj = tenants.find(t => t.id === inv.tenant_id) || { id: inv.tenant_id, name: inv.tenant_name, tenant_code: inv.tenant_code };

                          return (
                            <tr key={inv.id || idx} className={`border-0 border-b border-solid border-line ${isVoid ? 'opacity-65' : ''}`}>
                              <td className="p-3">
                                <div className="font-bold text-ink font-mono tabular-nums">
                                  {inv.invoice_number}
                                </div>
                                <div className="text-[11.5px] text-muted tabular-nums">
                                  {inv.created_at ? new Date(inv.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }) : 'N/A'}
                                </div>
                              </td>

                              <td className="p-3">
                                <div className="font-semibold text-ink">{inv.tenant_name}</div>
                                <div className="text-[11.5px] text-muted tabular-nums">
                                  <code>{inv.tenant_code}</code>
                                </div>
                              </td>

                              <td className="p-3">
                                {(() => {
                                  const rawDesc = String(inv.description || '');
                                  const modCode = inv.module_key || (rawDesc.startsWith('Module add-on request:') ? rawDesc.replace('Module add-on request:', '').trim() : '');
                                  const matchedMod = modCode ? catalog.find(c => c.process_code === modCode) : null;
                                  const displayDesc = matchedMod && rawDesc.startsWith('Module add-on request:')
                                    ? `${matchedMod.display_name} (${inv.requested_users || inv.total_seats || 'Workspace'} Users)`
                                    : (rawDesc || inv.category);
                                  return (
                                    <>
                                      <div className={`font-semibold text-[13px] ${isReduction ? 'text-red-600 dark:text-red-400' : 'text-ink'}`}>
                                        {displayDesc}
                                      </div>
                                      <div className="text-[11.5px] text-muted">
                                        {inv.gst_type === 'NON_GST' ? '🏷️ Non-GST Commercial Bill' : (inv.gst_type || 'IGST 18%')}
                                      </div>
                                      {isVoid && inv.void_reason && (
                                        <div className="text-[11px] text-red-600 dark:text-red-400 mt-0.5">{inv.void_reason}</div>
                                      )}
                                    </>
                                  );
                                })()}
                              </td>

                              <td className="p-3 text-right font-semibold text-ink tabular-nums">
                                {isReduction ? '₹0' : `₹${Number(inv.amount || 0).toLocaleString('en-IN')}`}
                              </td>

                              <td className="p-3 text-right text-muted tabular-nums">
                                {inv.gst_type === 'NON_GST' || isReduction ? '₹0' : `₹${Number(inv.tax_amount || 0).toLocaleString('en-IN')}`}
                              </td>

                              <td className={`p-3 text-right font-extrabold tabular-nums ${isPaid ? 'text-emerald-600 dark:text-emerald-400' : 'text-ink'}`}>
                                {isReduction ? '₹0' : `₹${Number(inv.total_payable || inv.amount || 0).toLocaleString('en-IN')}`}
                              </td>

                              <td className="p-3 text-center">
                                <span
                                  className={`px-2.5 py-1 rounded-xl text-[11.5px] font-extrabold ${
                                    isVoid
                                      ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                      : isPaid
                                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                        : (isReduction || isTrialOrLog)
                                          ? 'bg-slate-500/15 text-slate-700 dark:text-slate-300'
                                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                  }`}
                                >
                                  {statusUpper === 'CANCELLED' ? 'CANCELLED' : isVoid ? 'VOID / REVERSED' : isPaid ? 'PAID' : isReduction ? 'ADJUSTMENT' : statusUpper === 'TRIAL_LOG' ? 'TRIAL LOG' : isTrialOrLog ? 'LOGGED' : 'PENDING'}
                                </span>
                              </td>

                              <td className="p-3 text-center">
                                <div className="flex gap-1.5 justify-center">
                                  {!isReduction && !isTrialOrLog && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setActiveInvoiceData(inv);
                                          setInvoiceTenant(tenantObj);
                                          setInvoiceType(inv.invoice_type || (isPaid ? 'tax_invoice' : 'proforma'));
                                          setInvoiceGstMode(inv.gst_type || (inv.tax_amount === 0 ? 'NON_GST' : 'IGST'));
                                          setPayAmount(inv.amount ?? 0);
                                          setPayMonths(inv.months_added || 12);
                                          setPayUtr('');
                                        }}
                                        className="crm-saas-btn-secondary px-2.5 py-1 text-xs font-semibold border border-solid border-line-strong cursor-pointer text-accent inline-flex items-center gap-1"
                                        title="View, Print or Download Invoice"
                                      >
                                        <Eye size={13} /> View
                                      </button>

                                      {!isVoid && (
                                        <button
                                          type="button"
                                          onClick={() => handleShareWhatsApp(inv, tenantObj)}
                                          className="px-2 py-1 rounded-md border border-solid border-emerald-500/35 bg-emerald-500/12 hover:bg-emerald-500/20 text-xs font-semibold cursor-pointer text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1 transition-colors"
                                          title="Share on WhatsApp"
                                        >
                                          <MessageCircle size={13} />
                                        </button>
                                      )}

                                      {statusUpper === 'PENDING' && (
                                        <button
                                          type="button"
                                          onClick={() => handleCancelMasterProforma(inv.tenant_id, inv.invoice_number)}
                                          className="px-2 py-1 rounded-md border border-solid border-red-500/35 bg-red-500/12 hover:bg-red-500/20 text-[11.5px] font-semibold cursor-pointer text-red-700 dark:text-red-300 inline-flex items-center gap-0.5 transition-colors"
                                          title="Cancel pending proforma request"
                                        >
                                          <X size={12} /> Cancel
                                        </button>
                                      )}
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table></SaasDataTable>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* TAB 4: PENDING APPROVALS & REQUESTS QUEUE */}
      {activeTab === 'requests' && (
        <div>
          <div className="flex justify-between items-center mb-5 flex-wrap gap-3">
            <div>
              <h2 className="text-xl font-bold m-0 text-ink flex items-center gap-2">
                <Bell size={20} className="text-amber-600 dark:text-amber-400 shrink-0" /> Pending Approvals &amp; Client Requests
              </h2>
              <p className="hidden md:block text-[13.5px] text-muted m-0 mt-1">
                Actionable queue of unpaid Add-on Module requests, Extra Seat expansions, and Renewal Proformas awaiting payment confirmation.
              </p>
            </div>
            <button
              type="button"
              onClick={() => Promise.all([loadData(), loadMasterInvoices()])}
              disabled={loadingMasterInvoices}
              className="crm-saas-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-[13.5px] font-semibold border border-solid border-line-strong cursor-pointer"
            >
              <RefreshCw size={15} className={loadingMasterInvoices ? 'spin' : ''} /> Refresh Queue
            </button>
          </div>

          {(() => {
            const allPending = masterInvoices.filter(inv => String(inv.status || '').toUpperCase() === 'PENDING');
            const moduleReqs = allPending.filter(inv => inv.category === 'ADDON_MODULE');
            const seatReqs = allPending.filter(inv => inv.category === 'ADDON_SEATS');
            const renewalReqs = allPending.filter(inv => inv.category === 'RENEWAL_PROFORMA');
            const totalPendingSum = allPending.reduce((acc, i) => acc + (Number(i.total_payable) || Number(i.amount) || 0), 0);

            const filteredReqs = allPending.filter(inv => {
              if (pendingReqFilter !== 'ALL' && inv.category !== pendingReqFilter) return false;
              const q = (invoiceSearchQuery || '').trim().toLowerCase();
              if (!q) return true;
              return (
                (inv.tenant_name || '').toLowerCase().includes(q) ||
                (inv.tenant_code || '').toLowerCase().includes(q) ||
                (inv.invoice_number || '').toLowerCase().includes(q) ||
                (inv.description || '').toLowerCase().includes(q)
              );
            });

            return (
              <>
                <div className="grid grid-cols-2 gap-2 md:gap-4 mb-4 md:mb-5 md:grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))]">
                  <div className={`crm-saas-card min-w-0 ${styles.compact} p-4 border-l-4 border-l-amber-600`}>
                    <div className="text-xs font-bold text-muted uppercase">Total Pending Queue</div>
                    <div className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-1 tabular-nums">{allPending.length}</div>
                    <div className="text-xs text-muted tabular-nums">Pipeline: ₹{totalPendingSum.toLocaleString('en-IN')}</div>
                  </div>
                  <div className={`crm-saas-card min-w-0 ${styles.compact} p-4 border-l-4 border-l-indigo-600`}>
                    <div className="text-xs font-bold text-muted uppercase">Module Add-on Requests</div>
                    <div className="text-2xl font-extrabold text-indigo-600 dark:text-indigo-400 mt-1 tabular-nums">{moduleReqs.length}</div>
                    <div className="text-xs text-muted">Per-user module activations</div>
                  </div>
                  <div className={`crm-saas-card min-w-0 ${styles.compact} p-4 border-l-4 border-l-sky-600`}>
                    <div className="text-xs font-bold text-muted uppercase">Extra Seat Requests</div>
                    <div className="text-2xl font-extrabold text-sky-600 dark:text-sky-400 mt-1 tabular-nums">{seatReqs.length}</div>
                    <div className="text-xs text-muted">Workspace capacity expansions</div>
                  </div>
                  <div className={`crm-saas-card min-w-0 ${styles.compact} p-4 border-l-4 border-l-emerald-600`}>
                    <div className="text-xs font-bold text-muted uppercase">Renewal Proformas</div>
                    <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">{renewalReqs.length}</div>
                    <div className="text-xs text-muted">Auto &amp; manual renewal PIs</div>
                  </div>
                </div>

                <div className={`crm-saas-card min-w-0 ${styles.compact} p-5`}>
                  <UniversalFilterBar
                    variant="embedded"
                    className="mb-4"
                    searchValue={invoiceSearchQuery}
                    onSearchChange={setInvoiceSearchQuery}
                    searchPlaceholder="Search pending PI #, tenant name, module..."
                    searchAriaLabel="Search pending requests"
                    filters={
                      <div className="flex gap-1.5 flex-wrap items-center">
                        {[
                          { id: 'ALL', label: `All Pending (${allPending.length})` },
                          { id: 'ADDON_MODULE', label: `Modules (${moduleReqs.length})` },
                          { id: 'ADDON_SEATS', label: `Extra Seats (${seatReqs.length})` },
                          { id: 'RENEWAL_PROFORMA', label: `Renewals (${renewalReqs.length})` }
                        ].map(f => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setPendingReqFilter(f.id)}
                            className={`h-8 px-3 rounded-full border border-solid text-xs cursor-pointer tabular-nums transition-colors whitespace-nowrap ${
                              pendingReqFilter === f.id
                                ? 'border-indigo-600 dark:border-indigo-400 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-bold'
                                : 'border-line-strong bg-surface text-muted font-medium hover:bg-raised'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    }
                    activeFilterCount={pendingReqFilter !== 'ALL' ? 1 : 0}
                    onReset={() => {
                      setInvoiceSearchQuery('');
                      setPendingReqFilter('ALL');
                    }}
                    viewToggle={<TableViewToggle view={requestView} onChange={setRequestView} />}
                  />

                  <SaasDataTable id="requests" label="Pending requests" key={`req:${pendingReqFilter}:${invoiceSearchQuery}`} view={requestView} hideToggle={true}>
                    <table className="data-table w-full text-[13.5px]">
                      <thead>
                        <tr className="bg-raised border-0 border-b-2 border-solid border-line">
                          <th className="p-3 text-left w-[185px]">Proforma # &amp; Date (IST)</th>
                          <th className="p-3 text-left w-[175px]">Client Workspace</th>
                          <th className="p-3 text-left w-[120px]">Request Type</th>
                          <th className="p-3 text-left w-[250px]">Details &amp; Calculation Basis</th>
                          <th className="p-3 text-right w-[125px]">Total Payable</th>
                          <th className="p-3 text-center w-[220px]">Quick Approval</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredReqs.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="text-center p-10 text-muted">
                              🎉 No pending approval requests in this queue!
                            </td>
                          </tr>
                        ) : (
                          filteredReqs.map(inv => {
                            const tenantObj = tenants.find(t => t.id === inv.tenant_id) || { id: inv.tenant_id, name: inv.tenant_name, tenant_code: inv.tenant_code };
                            return (
                              <tr key={inv.invoice_number} className="border-0 border-b border-solid border-line">
                                <td className="p-3">
                                  <div className="font-bold font-mono text-indigo-700 dark:text-indigo-300 tabular-nums">{inv.invoice_number}</div>
                                  <div className="text-[11.5px] text-muted tabular-nums">
                                    {inv.created_at ? new Date(inv.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }) : '—'}
                                  </div>
                                </td>
                                <td className="p-3">
                                  <div className="font-bold text-ink">{inv.tenant_name}</div>
                                  <div className="text-[11.5px] text-muted tabular-nums"><code>{inv.tenant_code}</code></div>
                                </td>
                                <td className="p-3">
                                  <span className={`px-2 py-0.5 rounded-full text-[11.5px] font-bold ${
                                    inv.category === 'ADDON_MODULE'
                                      ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                                      : inv.category === 'ADDON_SEATS'
                                        ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  }`}>
                                    {inv.category === 'ADDON_MODULE' ? 'Module Add-on' : inv.category === 'ADDON_SEATS' ? 'Extra Seats' : 'Renewal PI'}
                                  </span>
                                </td>
                                <td className="p-3">
                                  <div className="font-semibold text-ink">{inv.description}</div>
                                  {inv.pricing_basis && (
                                    <div className="text-[11.5px] text-indigo-700 dark:text-indigo-300 mt-0.5">{inv.pricing_basis}</div>
                                  )}
                                </td>
                                <td className="p-3 text-right tabular-nums">
                                  <div className="font-extrabold text-ink">₹{Number(inv.total_payable || inv.amount || 0).toLocaleString('en-IN')}</div>
                                  <div className="text-[11px] text-muted">Base: ₹{Number(inv.amount || 0).toLocaleString('en-IN')}</div>
                                </td>
                                <td className="p-3 text-center">
                                  <div className="inline-flex gap-1.5 flex-wrap justify-center">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveInvoiceData(inv);
                                        setInvoiceTenant(tenantObj);
                                        setInvoiceType('proforma');
                                        setInvoiceGstMode(inv.gst_type || 'IGST');
                                        setPayAmount(inv.amount ?? 0);
                                        setPayMonths(inv.months_added || 12);
                                        setPayUtr('');
                                      }}
                                      className="px-2.5 py-1.5 rounded-md border-0 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1 transition-colors"
                                      title="Open Invoice & Record UTR Payment to Activate"
                                    >
                                      <CheckCircle2 size={13} /> Confirm Paid
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleCancelMasterProforma(inv.tenant_id, inv.invoice_number)}
                                      className="px-2.5 py-1.5 rounded-md border border-solid border-red-500/35 bg-red-500/12 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-semibold cursor-pointer transition-colors"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </SaasDataTable>
                </div>
              </>
            );
          })()}
        </div>
      )}

      {/* TAB 5: TRIALS, RENEWALS & EXPIRY AUDIT */}
      {activeTab === 'trials' && (
        <div>
          <div className="flex justify-between items-center mb-5 flex-wrap gap-3">
            <div>
              <h2 className="text-xl font-bold m-0 text-ink flex items-center gap-2">
                <Clock size={20} className="text-amber-600 dark:text-amber-400 shrink-0" /> Trials, Renewals &amp; Expiry Audit
              </h2>
              <p className="hidden md:block text-[13.5px] text-muted m-0 mt-1">
                Track expiring/expired workspaces and inspect the complete platform history of Free Trials, Manual Extensions, and Validity Edits (IST).
              </p>
            </div>
            <button
              type="button"
              onClick={() => Promise.all([loadData(), loadMasterInvoices()])}
              className="crm-saas-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-[13.5px] font-semibold border border-solid border-line-strong cursor-pointer"
            >
              <RefreshCw size={15} /> Refresh Audit
            </button>
          </div>

          {(() => {
            const clientTenants = tenants.filter(t => !t.is_master_hq && t.status !== 'DELETED' && t.status !== 'DRAFT');
            const expiringSoon = clientTenants.filter(t => t.subscription?.is_expiring_soon || (t.subscription?.days_remaining != null && t.subscription.days_remaining <= 15 && !t.subscription.is_expired));
            const expired = clientTenants.filter(t => t.subscription?.is_expired || t.status === 'EXPIRED');
            const onTrial = clientTenants.filter(t => t.status === 'TRIAL' || t.subscription?.status === 'TRIAL');
            const auditEvents = masterInvoices.filter(inv =>
              ['TRIAL_GRANT', 'MANUAL_EXTENSION', 'VALIDITY_ADJUSTMENT'].includes(inv.category || inv.operation) &&
              (!trialAuditSearch.trim() ||
                (inv.tenant_name || '').toLowerCase().includes(trialAuditSearch.trim().toLowerCase()) ||
                (inv.tenant_code || '').toLowerCase().includes(trialAuditSearch.trim().toLowerCase()) ||
                (inv.invoice_number || '').toLowerCase().includes(trialAuditSearch.trim().toLowerCase()) ||
                (inv.description || '').toLowerCase().includes(trialAuditSearch.trim().toLowerCase()))
            );

            return (
              <div className="flex flex-col gap-6">
                <div className="grid grid-cols-2 gap-2 md:gap-4 md:grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))]">
                  <div className={`crm-saas-card min-w-0 ${styles.compact} p-4 border-l-4 border-l-amber-600`}>
                    <div className="text-xs font-bold text-muted uppercase">Expiring Within 15 Days</div>
                    <div className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-1 tabular-nums">{expiringSoon.length}</div>
                    <div className="text-xs text-muted">Workspaces needing renewal</div>
                  </div>
                  <div className={`crm-saas-card min-w-0 ${styles.compact} p-4 border-l-4 border-l-red-600`}>
                    <div className="text-xs font-bold text-muted uppercase">Expired Workspaces</div>
                    <div className="text-2xl font-extrabold text-red-600 dark:text-red-400 mt-1 tabular-nums">{expired.length}</div>
                    <div className="text-xs text-muted">Locked pending payment/trial</div>
                  </div>
                  <div className={`crm-saas-card min-w-0 ${styles.compact} p-4 border-l-4 border-l-blue-600`}>
                    <div className="text-xs font-bold text-muted uppercase">Active Trial Accounts</div>
                    <div className="text-2xl font-extrabold text-blue-600 dark:text-blue-400 mt-1 tabular-nums">{onTrial.length}</div>
                    <div className="text-xs text-muted">Currently evaluating CRM</div>
                  </div>
                  <div className={`crm-saas-card min-w-0 ${styles.compact} p-4 border-l-4 border-l-violet-600`}>
                    <div className="text-xs font-bold text-muted uppercase">Trial &amp; Extension Logs</div>
                    <div className="text-2xl font-extrabold text-violet-600 dark:text-violet-400 mt-1 tabular-nums">{auditEvents.length}</div>
                    <div className="text-xs text-muted">Recorded non-payment grants</div>
                  </div>
                </div>

                {/* Expiry & Renewal Radar */}
                <div className={`crm-saas-card min-w-0 ${styles.compact} p-5`}>
                  <h3 className="m-0 mb-3.5 text-base font-bold text-ink tabular-nums">
                    Client Expiry &amp; Renewal Radar ({clientTenants.length})
                  </h3>
                  <SaasDataTable id="trials-radar" label="Renewals">
                    <table className="data-table w-full text-[13.5px]">
                      <thead>
                        <tr className="bg-raised border-0 border-b-2 border-solid border-line">
                          <th className="p-2.5 text-left w-[200px]">Client Workspace</th>
                          <th className="p-2.5 text-left w-[120px]">Status</th>
                          <th className="p-2.5 text-left w-[150px]">Expiry Date (IST)</th>
                          <th className="p-2.5 text-right w-[145px]">Est. Renewal Base</th>
                          <th className="p-2.5 text-center w-[345px]">Quick Lifecycle Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {clientTenants.length === 0 ? (
                          <tr><td colSpan={5} className="text-center p-8 text-muted">No client workspaces found.</td></tr>
                        ) : (
                          clientTenants.map(t => {
                            const sub = t.subscription;
                            const dLeft = sub?.days_remaining;
                            const estRenewal = estimateTenantRenewalAmount(t, SAAS_CYCLE_MONTHS[sub?.billing_cycle] || 12);
                            const expiryText = sub?.valid_until ? new Date(sub.valid_until).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }) : 'N/A';
                            return (
                              <tr key={t.id} className="border-0 border-b border-solid border-line">
                                <td className="p-2.5">
                                  <div className="font-bold text-ink">{t.name}</div>
                                  <div className="text-[11.5px] text-muted tabular-nums"><code>{t.tenant_code}</code> • {t.user_seat_limit} Seats</div>
                                </td>
                                <td className="p-2.5">
                                  <span className={`px-2 py-0.5 rounded-xl text-[11.5px] font-bold ${
                                    sub?.is_expired
                                      ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                      : sub?.is_expiring_soon
                                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                        : t.status === 'TRIAL'
                                          ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  }`}>
                                    {sub?.is_expired ? 'EXPIRED' : sub?.is_expiring_soon ? 'EXPIRING SOON' : t.status}
                                  </span>
                                </td>
                                <td className="p-2.5 tabular-nums">
                                  <div className="font-semibold text-ink">{expiryText}</div>
                                  <div className={`text-[11.5px] font-semibold ${dLeft != null && dLeft <= 7 ? 'text-red-600 dark:text-red-400' : 'text-muted'}`}>
                                    {dLeft == null ? '—' : dLeft <= 0 ? 'Expired' : `${dLeft} Day${dLeft === 1 ? '' : 's'} Left`}
                                  </div>
                                </td>
                                <td className="p-2.5 text-right font-bold text-ink tabular-nums">
                                  ₹{estRenewal.toLocaleString('en-IN')}
                                  <div className="text-[11px] text-muted font-normal">{sub?.billing_cycle || 'YEARLY'}</div>
                                </td>
                                <td className="p-2.5 text-center">
                                  <div className="inline-flex gap-1.5 flex-wrap justify-center">
                                    <button
                                      type="button"
                                      onClick={() => { setTrialModalTenant(t); setTrialDaysInput(7); setCustomTrialInput(''); }}
                                      className="px-2 py-1 rounded-md border border-solid border-amber-500/45 bg-amber-500/12 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-xs font-semibold cursor-pointer transition-colors"
                                    >
                                      🎁 Trial
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleExtend(t.id, 1)}
                                      disabled={extendingId === t.id}
                                      className="px-2 py-1 rounded-md border border-solid border-line-strong bg-raised hover:bg-surface text-ink text-xs font-semibold cursor-pointer transition-colors"
                                      title="Add 1 Month"
                                    >
                                      +1M
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleExtend(t.id, 6)}
                                      disabled={extendingId === t.id}
                                      className="px-2 py-1 rounded-md border border-solid border-blue-500/45 bg-blue-500/12 hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 text-xs font-semibold cursor-pointer transition-colors"
                                      title="Add 6 Months"
                                    >
                                      +6M
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleExtend(t.id, 12)}
                                      disabled={extendingId === t.id}
                                      className="px-2 py-1 rounded-md border-0 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer transition-colors"
                                      title="Add 1 Year"
                                    >
                                      +1Y
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenEditValidity(t)}
                                      className="px-2 py-1 rounded-md border border-solid border-indigo-500/40 bg-indigo-500/12 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-xs font-semibold cursor-pointer transition-colors"
                                    >
                                      Edit Date
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenInvoice(t, 'proforma')}
                                      className="px-2 py-1 rounded-md border border-solid border-violet-500/45 bg-violet-500/12 hover:bg-violet-500/20 text-violet-700 dark:text-violet-300 text-xs font-semibold cursor-pointer transition-colors"
                                    >
                                      Invoice / PI
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenBillingHistory(t)}
                                      className="px-2 py-1 rounded-md border border-solid border-sky-500/45 bg-sky-500/12 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 text-xs font-semibold cursor-pointer transition-colors"
                                    >
                                      Ledger
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </SaasDataTable>
                </div>

                {/* Full Platform Trial & Manual Extension Log */}
                <div className={`crm-saas-card min-w-0 ${styles.compact} p-5`}>
                  <h3 className="m-0 mb-3 text-base font-bold text-ink tabular-nums">
                    Trial Grants &amp; Manual Validity Audit Log ({auditEvents.length})
                  </h3>
                  <UniversalFilterBar
                    variant="embedded"
                    className="mb-3.5"
                    searchValue={trialAuditSearch}
                    onSearchChange={setTrialAuditSearch}
                    searchPlaceholder="Search workspace, TRL #..."
                    searchAriaLabel="Search trial audit log"
                  />
                  <SaasDataTable id="trials-audit" key={`audit:${trialAuditSearch}`} label="Trial history">
                    <table className="data-table w-full text-[13.5px]">
                      <thead>
                        <tr className="bg-raised border-0 border-b-2 border-solid border-line">
                          <th className="p-2.5 text-left w-[170px]">Ref # &amp; Date (IST)</th>
                          <th className="p-2.5 text-left w-[170px]">Workspace</th>
                          <th className="p-2.5 text-left w-[250px]">Action Description</th>
                          <th className="p-2.5 text-left w-[140px]">New Expiry (IST)</th>
                          <th className="p-2.5 text-center w-[110px]">Type</th>
                        </tr>
                      </thead>
                      <tbody>
                        {auditEvents.length === 0 ? (
                          <tr><td colSpan={5} className="text-center p-8 text-muted">No trial grant or manual validity adjustment logs recorded yet. Grants made going forward appear here automatically.</td></tr>
                        ) : (
                          auditEvents.map(ev => (
                            <tr key={ev.invoice_number} className="border-0 border-b border-solid border-line">
                              <td className="px-2.5 py-2.5">
                                <div className="font-bold font-mono text-ink tabular-nums">{ev.invoice_number}</div>
                                <div className="text-[11.5px] text-muted tabular-nums">
                                  {ev.created_at ? new Date(ev.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) : '—'}
                                </div>
                              </td>
                              <td className="px-2.5 py-2.5">
                                <div className="font-semibold text-ink">{ev.tenant_name}</div>
                                <div className="text-[11.5px] text-muted tabular-nums"><code>{ev.tenant_code}</code></div>
                              </td>
                              <td className="px-2.5 py-2.5 text-ink font-medium">{ev.description}</td>
                              <td className="px-2.5 py-2.5 font-semibold text-ink tabular-nums">
                                {ev.valid_until ? new Date(ev.valid_until).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
                              </td>
                              <td className="px-2.5 py-2.5 text-center">
                                <span className={`px-2 py-0.5 rounded-xl text-[11px] font-bold ${
                                  ev.category === 'TRIAL_GRANT'
                                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                    : 'bg-slate-500/15 text-slate-700 dark:text-slate-300'
                                }`}>
                                  {ev.category === 'TRIAL_GRANT' ? 'TRIAL GRANT' : ev.category === 'MANUAL_EXTENSION' ? 'MANUAL EXT' : 'VALIDITY EDIT'}
                                </span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </SaasDataTable>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* TAB 6: USAGE QUOTAS & CLIENT MODULE MATRIX */}
      {activeTab === 'analytics' && (
        <div>
          <div className="flex justify-between items-center mb-5 flex-wrap gap-3">
            <div>
              <h2 className="text-xl font-bold m-0 text-ink flex items-center gap-2">
                <BarChart3 size={20} className="text-indigo-600 dark:text-indigo-400 shrink-0" /> Usage Quotas &amp; Client Module Matrix
              </h2>
              <p className="hidden md:block text-[13.5px] text-muted m-0 mt-1">
                Compare active seats, calling quotas, SMTP accounts, estimated recurring revenue, and per-module licensed user counts across all workspaces.
              </p>
            </div>
            <button
              type="button"
              onClick={loadData}
              className="crm-saas-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-[13.5px] font-semibold border border-solid border-line-strong cursor-pointer"
            >
              <RefreshCw size={15} /> Refresh Matrix
            </button>
          </div>

          {(() => {
            const clientTenants = tenants.filter(t => !t.is_master_hq && t.status !== 'DELETED' && t.status !== 'DRAFT');
            const totalActiveUsers = clientTenants.reduce((s, t) => s + (Number(t.active_users_count) || 0), 0);
            const totalSeatLimit = clientTenants.reduce((s, t) => s + (Number(t.user_seat_limit) || 0), 0);
            const totalCallingSeats = clientTenants.reduce((s, t) => s + (Number(t.calling_seats_limit) || 0), 0);
            const totalSmtpAccounts = clientTenants.reduce((s, t) => s + (Number(t.smtp_accounts_limit) || 0), 0);
            const estArr = clientTenants.reduce((s, t) => {
              const months = SAAS_CYCLE_MONTHS[t.subscription?.billing_cycle] || 12;
              const cycleVal = estimateTenantRenewalAmount(t, months);
              return s + Math.round((cycleVal / months) * 12);
            }, 0);
            const estMrr = Math.round(estArr / 12);
            const matrixMods = (catalog || []).filter(p => p.is_active !== false && !SAAS_INTERNAL_KEYS.has(p.process_code));

            return (
              <div className="flex flex-col gap-6">
                <div className="grid grid-cols-2 gap-2 md:gap-4 md:grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))]">
                  <div className={`crm-saas-card min-w-0 ${styles.compact} p-4 border-l-4 border-l-emerald-600`}>
                    <div className="text-xs font-bold text-muted uppercase">Est. Monthly Run Rate (MRR)</div>
                    <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">₹{estMrr.toLocaleString('en-IN')}</div>
                    <div className="text-xs text-muted tabular-nums">Est. ARR: ₹{estArr.toLocaleString('en-IN')} / yr</div>
                  </div>
                  <div className={`crm-saas-card min-w-0 ${styles.compact} p-4 border-l-4 border-l-blue-600`}>
                    <div className="text-xs font-bold text-muted uppercase">User Seat Utilization</div>
                    <div className="text-2xl font-extrabold text-blue-600 dark:text-blue-400 mt-1 tabular-nums">{totalActiveUsers} / {totalSeatLimit}</div>
                    <div className="text-xs text-muted tabular-nums">{totalSeatLimit > 0 ? Math.round((totalActiveUsers / totalSeatLimit) * 100) : 0}% active across {clientTenants.length} clients</div>
                  </div>
                  <div className={`crm-saas-card min-w-0 ${styles.compact} p-4 border-l-4 border-l-sky-600`}>
                    <div className="text-xs font-bold text-muted uppercase">Total Calling Quotas</div>
                    <div className="text-2xl font-extrabold text-sky-600 dark:text-sky-400 mt-1 tabular-nums">{totalCallingSeats} Seats</div>
                    <div className="text-xs text-muted">Managed + BYOC client agents</div>
                  </div>
                  <div className={`crm-saas-card min-w-0 ${styles.compact} p-4 border-l-4 border-l-violet-600`}>
                    <div className="text-xs font-bold text-muted uppercase">SMTP Server Quotas</div>
                    <div className="text-2xl font-extrabold text-violet-600 dark:text-violet-400 mt-1 tabular-nums">{totalSmtpAccounts}</div>
                    <div className="text-xs text-muted">Outbound client email limits</div>
                  </div>
                </div>

                {/* Workspace Quotas & Utilization */}
                <div className={`crm-saas-card min-w-0 ${styles.compact} p-5`}>
                  <h3 className="m-0 mb-3.5 text-base font-bold text-ink">Workspace Seat, Calling &amp; Revenue Summary</h3>
                  <SaasDataTable id="usage-quotas" label="Seat and revenue summary">
                    <table className="data-table w-full text-[13.5px]">
                      <thead>
                        <tr className="bg-raised border-0 border-b-2 border-solid border-line">
                          <th className="p-2.5 text-left w-[200px]">Client Workspace</th>
                          <th className="p-2.5 text-center w-[150px]">Active / Limit Seats</th>
                          <th className="p-2.5 text-center w-[160px]">Calling Quota</th>
                          <th className="p-2.5 text-center w-[95px]">SMTP Limit</th>
                          <th className="p-2.5 text-center w-[115px]">Active Modules</th>
                          <th className="p-2.5 text-right w-[150px]">Est. Yearly Value</th>
                        </tr>
                      </thead>
                      <tbody>
                        {clientTenants.map(t => {
                          const pct = t.user_seat_limit > 0 ? Math.min(100, Math.round((t.active_users_count / t.user_seat_limit) * 100)) : 0;
                          const nonRedundantCount = (t.entitlement_details || []).filter(d => !d.included_in_combo).length;
                          const yearlyVal = estimateTenantRenewalAmount(t, 12);
                          return (
                            <tr key={t.id} className="border-0 border-b border-solid border-line">
                              <td className="p-2.5">
                                <div className="font-bold text-ink">{t.name}</div>
                                <div className="text-[11.5px] text-muted tabular-nums"><code>{t.tenant_code}</code> • {t.branches?.length || 1} Branches</div>
                              </td>
                              <td className="p-2.5 text-center tabular-nums">
                                <div className="font-bold text-ink">{t.active_users_count} / {t.user_seat_limit} ({pct}%)</div>
                                <div className="h-[5px] bg-raised rounded-full overflow-hidden mt-1">
                                  <div className={`h-full ${pct > 90 ? 'bg-red-600' : 'bg-blue-600'}`} style={{ width: `${pct}%` }} />
                                </div>
                              </td>
                              <td className="p-2.5 text-center tabular-nums">
                                <span className="inline-flex items-center gap-1 font-semibold text-sky-700 dark:text-sky-300">
                                  <Phone size={12} /> {t.calling_seats_limit || 5} ({t.calling_mode === 'byoc' ? 'BYOC' : 'Managed'})
                                </span>
                              </td>
                              <td className="p-2.5 text-center font-bold tabular-nums">
                                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
                                  <Mail size={12} /> {t.smtp_accounts_limit || 1}
                                </span>
                              </td>
                              <td className="p-2.5 text-center font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
                                {nonRedundantCount || (t.entitlements || []).length}
                              </td>
                              <td className="p-2.5 text-right font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                ₹{yearlyVal.toLocaleString('en-IN')}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </SaasDataTable>
                </div>

                {/* Module Licensing Matrix */}
                <div className={`crm-saas-card min-w-0 ${styles.compact} p-5`}>
                  <h3 className="m-0 mb-3.5 text-base font-bold text-ink">Client × Business Module Licensing Matrix</h3>
                  <SaasDataTable id="module-matrix" label="Module matrix">
                    <table className="data-table w-full text-xs">
                      <thead>
                        <tr className="bg-raised border-0 border-b-2 border-solid border-line">
                          <th className="p-2.5 text-left w-[185px]">Client Workspace</th>
                          {matrixMods.map(m => (
                            <th key={m.process_code} className="p-2 text-center w-[115px]" title={m.display_name}>
                              <div className="font-bold leading-tight text-ink">{m.display_name}</div>
                              <div className="text-[10.5px] text-muted font-medium tabular-nums">₹{m.monthly_rate_per_user}/u</div>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {clientTenants.map(t => {
                          const detailMap = new Map((t.entitlement_details || []).map(d => [d.module_key, d]));
                          const pendMap = new Map((t.pending_requests || []).filter(r => r.category === 'ADDON_MODULE' && r.module_key).map(r => [r.module_key, r]));
                          return (
                            <tr key={t.id} className="border-0 border-b border-solid border-line">
                              <td className="p-2.5">
                                <div className="font-bold text-ink">{t.name}</div>
                                <div className="text-[11px] text-muted tabular-nums"><code>{t.tenant_code}</code></div>
                              </td>
                              {matrixMods.map(m => {
                                const det = detailMap.get(m.process_code);
                                const pend = pendMap.get(m.process_code);
                                return (
                                  <td key={m.process_code} className="p-2 text-center tabular-nums">
                                    {det ? (() => {
                                      const used = Number(det.used_seats ?? 0);
                                      const licensed = Number(det.licensed_seats || 0);
                                      const isOver = !det.included_in_combo && licensed > 0 && used > licensed;
                                      return (
                                        <span
                                          title={det.included_in_combo
                                            ? `Included in Combo (${used} active users)`
                                            : `${det.display_name}: ${used} / ${licensed} users used (${det.staff_used_seats ?? 0} staff + ${det.admin_used_seats ?? 0} admin)`}
                                          className={`inline-block px-1.5 py-0.5 rounded-md text-[11px] font-bold ${
                                            det.included_in_combo
                                              ? 'bg-slate-500/15 text-slate-600 dark:text-slate-300'
                                              : isOver
                                                ? 'bg-red-500/15 text-red-700 dark:text-red-300 border border-solid border-red-500/35'
                                                : det.has_custom_seats
                                                  ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                                                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                          }`}
                                        >
                                          {det.included_in_combo ? `Combo (${used}u)` : `${used}/${det.licensed_seats}u`}
                                        </span>
                                      );
                                    })() : pend ? (
                                      <span
                                        className="inline-block px-1.5 py-0.5 rounded-md text-[11px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                        title={`Pending ${pend.invoice_number}`}
                                      >
                                        ⏳ {pend.requested_users || t.user_seat_limit}u
                                      </span>
                                    ) : (
                                      <span className="text-muted/60 font-bold">—</span>
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </SaasDataTable>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Telephony & Calling Seats Configuration Modal */}
      {telephonyModalTenant && (
        <div className="crm-saas-modal-backdrop z-[100000]">
          <div className={`crm-saas-modal min-w-0 ${styles.compact} p-7 w-full max-w-[620px] max-h-[92vh] overflow-y-auto`}>
            {/* Modal Header */}
            <div className="flex justify-between items-start border-0 border-b border-solid border-line pb-3.5 mb-5">
              <div>
                <h3 className="text-lg font-extrabold m-0 text-sky-700 dark:text-sky-300 flex items-center gap-2">
                  <Phone size={22} className="text-sky-600 dark:text-sky-400 shrink-0" />
                  Telephony &amp; Calling Seats Configuration
                </h3>
                <p className="m-0 mt-1 text-[13px] text-muted">
                  Workspace: <strong className="text-ink">{telephonyModalTenant.name}</strong> ({telephonyModalTenant.tenant_code})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTelephonyModalTenant(null)}
                className="bg-transparent border-0 cursor-pointer p-1 text-muted hover:text-ink transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            {telephonyLoading ? (
              <div className="p-12 text-center text-muted">
                <RefreshCw size={24} className="spin mx-auto mb-3" />
                <div>Loading telephony credentials &amp; seat settings...</div>
              </div>
            ) : (
              <div className="flex flex-col gap-5">
                {/* Section 1: Calling Mode Selector */}
                <div>
                  <label className="text-[13.5px] font-bold text-ink block mb-2">
                    Telephony Infrastructure &amp; Calling Mode
                  </label>
                  <div className={`${styles.split} grid grid-cols-2 gap-3`}>
                    <div
                      onClick={() => setTelephonyMode('managed')}
                      className={`p-3.5 rounded-lg border-2 border-solid cursor-pointer transition-all ${
                        telephonyMode === 'managed'
                          ? 'border-sky-600 dark:border-sky-400 bg-sky-500/12'
                          : 'border-line bg-raised hover:border-line-strong'
                      }`}
                    >
                      <div className={`font-bold text-sm flex items-center gap-1.5 ${telephonyMode === 'managed' ? 'text-sky-700 dark:text-sky-300' : 'text-ink'}`}>
                        <ShieldCheck size={16} className={telephonyMode === 'managed' ? 'text-sky-600 dark:text-sky-400' : 'text-muted'} />
                        Managed by Platform
                      </div>
                      <div className="text-xs text-muted mt-1.5 leading-snug">
                        Platform SuperAdmin Plivo account trunk. No client Plivo credentials needed.
                      </div>
                    </div>

                    <div
                      onClick={() => setTelephonyMode('byoc')}
                      className={`p-3.5 rounded-lg border-2 border-solid cursor-pointer transition-all ${
                        telephonyMode === 'byoc'
                          ? 'border-violet-600 dark:border-violet-400 bg-violet-500/12'
                          : 'border-line bg-raised hover:border-line-strong'
                      }`}
                    >
                      <div className={`font-bold text-sm flex items-center gap-1.5 ${telephonyMode === 'byoc' ? 'text-violet-700 dark:text-violet-300' : 'text-ink'}`}>
                        <Key size={16} className={telephonyMode === 'byoc' ? 'text-violet-600 dark:text-violet-400' : 'text-muted'} />
                        BYOC (Client Plivo)
                      </div>
                      <div className="text-xs text-muted mt-1.5 leading-snug">
                        Bring Your Own Carrier. Client connects their own Plivo Auth ID &amp; Auth Token.
                      </div>
                    </div>
                  </div>
                </div>

                {/* Section 2: BYOC Credentials (If BYOC or override) */}
                {telephonyMode === 'byoc' ? (
                  <div className="p-4 bg-violet-500/10 rounded-lg border border-solid border-violet-500/30 flex flex-col gap-3.5">
                    <div className="text-[13px] font-bold text-violet-700 dark:text-violet-300">
                      🔑 Client Plivo Carrier Credentials
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-ink block mb-1">
                        Plivo Auth ID (API ID)
                      </label>
                      <input
                        type="text"
                        value={telephonyAuthId}
                        onChange={e => setTelephonyAuthId(e.target.value)}
                        placeholder="e.g. MAMZXXXXXXXXXXXXXXXX"
                        className="crm-saas-input w-full py-2 px-3 border border-solid border-violet-400/60 text-[13.5px] font-mono"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-ink block mb-1">
                        Plivo Auth Token (API Secret)
                      </label>
                      <div className="relative">
                        <input
                          type={telephonyShowToken ? 'text' : 'password'}
                          value={telephonyAuthToken}
                          onChange={e => setTelephonyAuthToken(e.target.value)}
                          placeholder="Enter Plivo Auth Token..."
                          className="crm-saas-input w-full py-2 pr-9 pl-3 border border-solid border-violet-400/60 text-[13.5px] font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => setTelephonyShowToken(!telephonyShowToken)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 bg-transparent border-0 cursor-pointer text-violet-600 dark:text-violet-400"
                        >
                          {telephonyShowToken ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="py-3 px-4 bg-emerald-500/12 rounded-lg border border-solid border-emerald-500/30 text-[13px] text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                    <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Platform Plivo credentials are automatically assigned and safely encrypted.</span>
                  </div>
                )}

                {/* Section 3: Outbound Caller ID */}
                <div>
                  <label className="text-[13.5px] font-bold text-ink block mb-1.5">
                    Outbound Caller ID (Virtual Number)
                  </label>
                  <input
                    type="text"
                    value={telephonyFromNumber}
                    onChange={e => setTelephonyFromNumber(e.target.value)}
                    placeholder="+918035340622"
                    className="crm-saas-input w-full py-2 px-3 text-[13.5px] border border-solid border-line-strong tabular-nums"
                  />
                  <span className="text-[11.5px] text-muted mt-1 block">
                    Customers see this number when agents call them from this workspace.
                  </span>
                </div>

                {/* Section 4: Calling Seat Quota Limit */}
                <div>
                  <label className="text-[13.5px] font-bold text-ink block mb-1.5">
                    Calling Seat Quota (HQ + Branches Total)
                  </label>
                  <div className="flex items-center gap-2 mb-2 flex-wrap">
                    {[5, 10, 20, 50, 100].map(s => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setTelephonySeatLimit(s)}
                        className={`px-3 py-1.5 rounded-md border border-solid text-[13px] font-semibold cursor-pointer tabular-nums transition-colors ${
                          telephonySeatLimit === s
                            ? 'border-sky-600 bg-sky-600 text-white'
                            : 'border-line-strong bg-surface text-ink hover:bg-raised'
                        }`}
                      >
                        {s} Seats
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      type="number"
                      min="1"
                      max="500"
                      value={telephonySeatLimit}
                      onChange={e => setTelephonySeatLimit(Math.max(1, parseInt(e.target.value, 10) || 1))}
                      className="crm-saas-input w-[120px] py-2 px-3 text-sm font-bold border border-solid border-line-strong tabular-nums"
                    />
                    <span className="text-[13px] text-muted">
                      Maximum active calling agents allowed across Headquarter &amp; all Branches.
                    </span>
                  </div>
                </div>

                {/* Footer Actions */}
                <div className="flex justify-end gap-3 mt-3 border-0 border-t border-solid border-line pt-4">
                  <button
                    type="button"
                    onClick={() => setTelephonyModalTenant(null)}
                    disabled={telephonySaving}
                    className="crm-saas-btn-secondary py-2.5 px-5 text-[13.5px] cursor-pointer font-semibold text-muted border border-solid border-line-strong"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveTelephonyConfig}
                    disabled={telephonySaving}
                    className={`py-2.5 px-6 rounded-lg border-0 bg-sky-600 hover:bg-sky-700 text-white text-[13.5px] font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors ${
                      telephonySaving ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
                    }`}
                  >
                    {telephonySaving ? <RefreshCw size={15} className="spin" /> : <Save size={15} />}
                    {telephonySaving ? 'Saving...' : 'Save Telephony Configuration'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* User Seats Expansion & Downgrade Modal */}
      {seatModalTenant && (() => {
        const currSeats = seatModalTenant.user_seat_limit || 5;
        const targetSeats = Math.max(1, parseInt(newSeatValue, 10) || 1);
        const isDowngrade = targetSeats < currSeats;
        const excessUsers = Math.max(0, tenantActiveUsers.length - targetSeats);

        return (
          <div className="crm-saas-modal-backdrop z-[100000]">
            <div className={`crm-saas-modal min-w-0 ${styles.compact} p-7 w-full max-w-[640px] max-h-[92vh] overflow-y-auto`}>
              {/* Header */}
              <div className="flex justify-between items-start border-0 border-b border-solid border-line pb-3.5 mb-5">
                <div>
                  <h3 className={`text-xl font-extrabold m-0 flex items-center gap-2 ${isDowngrade ? 'text-red-700 dark:text-red-400' : 'text-ink'}`}>
                    {isDowngrade ? (
                      <>
                        <ArrowDownCircle size={22} className="text-red-600 dark:text-red-400 shrink-0" />
                        User Seats Downgrade &amp; License Hold Workflow
                      </>
                    ) : (
                      <>
                        <Users size={22} className="text-blue-600 dark:text-blue-400 shrink-0" />
                        User Seats Expansion &amp; Add-on Invoice
                      </>
                    )}
                  </h3>
                  <p className="text-muted text-[13px] m-0 mt-1 tabular-nums">
                    Workspace: <strong className="text-ink">{seatModalTenant.name}</strong> (<code>{seatModalTenant.tenant_code}</code>) | Current: <strong className="text-ink">{currSeats} Users</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSeatModalTenant(null)}
                  className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink transition-colors"
                >
                  <X size={20} />
                </button>
              </div>

              {/* Step 1: Seat Counter / Limit Selector */}
              <div className="bg-raised p-4 rounded-lg border border-solid border-line mb-5">
                <label className="block text-[13px] font-bold text-ink mb-2">
                  1. SELECT NEW TOTAL SEAT LIMIT:
                </label>
                <div className="flex items-center gap-3.5 flex-wrap">
                  <div className="bg-surface border border-solid border-line-strong rounded-md py-1.5 px-3.5 text-sm text-muted tabular-nums">
                    Current: <strong className="text-ink">{currSeats}</strong> Seats
                  </div>
                  <span className="text-lg font-bold text-muted">➜</span>
                  <input
                    type="number"
                    min="1"
                    max="10000"
                    value={newSeatValue}
                    onChange={(e) => handleSeatSeatsChange(e.target.value)}
                    className={`crm-saas-input w-[120px] py-2 px-3 border-2 border-solid text-[17px] font-bold tabular-nums ${
                      isDowngrade
                        ? 'border-red-600 text-red-700 dark:text-red-300'
                        : 'border-blue-600 text-blue-700 dark:text-blue-300'
                    }`}
                  />
                  <span className={`py-1.5 px-3 rounded-2xl text-[13px] font-extrabold tabular-nums ${
                    isDowngrade
                      ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                      : targetSeats > currSeats
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-slate-500/15 text-slate-700 dark:text-slate-300'
                  }`}>
                    {isDowngrade
                      ? `-${currSeats - targetSeats} Seats (Downgrade)`
                      : targetSeats > currSeats
                      ? `+${targetSeats - currSeats} Additional Seats (Expansion)`
                      : 'No Change in Seats'}
                  </span>
                </div>
              </div>

              {/* DOWNSCALE / DOWNGRADE BRANCH */}
              {isDowngrade ? (
                <div className="flex flex-col gap-4 mb-5">
                  {/* Quota Audit Box */}
                  <div className={`p-4 rounded-lg border border-solid ${
                    excessUsers > 0
                      ? 'bg-amber-500/12 border-amber-500/35'
                      : 'bg-emerald-500/12 border-emerald-500/35'
                  }`}>
                    <div className="flex items-center justify-between mb-1.5 flex-wrap gap-1.5">
                      <div className={`flex items-center gap-1.5 font-bold text-sm ${
                        excessUsers > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300'
                      }`}>
                        {excessUsers > 0 ? <AlertTriangle size={18} /> : <CheckCircle2 size={18} />}
                        {excessUsers > 0 ? 'Excess Active Employees Detected' : 'Quota Clean: Ready to Downgrade'}
                      </div>
                      <span className="text-xs font-bold text-muted tabular-nums">
                        Active: <strong className="text-ink">{tenantActiveUsers.length}</strong> | Target Limit: <strong className="text-ink">{targetSeats}</strong>
                      </span>
                    </div>

                    {excessUsers > 0 ? (
                      <p className="m-0 text-[13px] text-amber-800 dark:text-amber-200 leading-relaxed">
                        Workspace currently has <strong>{tenantActiveUsers.length} active users</strong>, which exceeds the new limit of <strong>{targetSeats} seats</strong>.
                        Please select at least <strong>{excessUsers} user(s) to put on HOLD</strong> (deactivated) to fulfill the new seat quota.
                      </p>
                    ) : (
                      <p className="m-0 text-[13px] text-emerald-800 dark:text-emerald-200 leading-relaxed">
                        Workspace has only <strong>{tenantActiveUsers.length} active users</strong>, which is already within the target limit of <strong>{targetSeats} seats</strong>.
                        No employees need to be held. You can proceed with the downgrade immediately!
                      </p>
                    )}
                  </div>

                  {/* Employee Hold Selection Checklist */}
                  {excessUsers > 0 && (
                    <div className="bg-surface border border-solid border-line rounded-lg p-4">
                      <div className="flex justify-between items-center mb-2.5 gap-2 flex-wrap">
                        <label className="text-[13px] font-bold text-ink m-0 flex items-center gap-1.5 tabular-nums">
                          <UserX size={15} className="text-red-600 dark:text-red-400" />
                          SELECT EMPLOYEES TO PUT ON HOLD ({selectedHoldUserIds.length} / {excessUsers} selected):
                        </label>
                        <span className={`text-xs font-extrabold py-0.5 px-2 rounded-xl tabular-nums ${
                          selectedHoldUserIds.length >= excessUsers
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-red-500/15 text-red-700 dark:text-red-300'
                        }`}>
                          {selectedHoldUserIds.length >= excessUsers ? '✓ Quota Met' : `Need ${excessUsers - selectedHoldUserIds.length} more`}
                        </span>
                      </div>

                      <div className="max-h-[220px] overflow-y-auto border border-solid border-line rounded-md">
                        {tenantActiveUsers.length === 0 ? (
                          <div className="p-4 text-center text-muted text-[13px]">
                            No active users found.
                          </div>
                        ) : (
                          tenantActiveUsers.map((u) => {
                            const isSelected = selectedHoldUserIds.includes(u.user_id);
                            return (
                              <div
                                key={u.user_id}
                                onClick={() => {
                                  if (!u.can_hold) return;
                                  if (isSelected) {
                                    setSelectedHoldUserIds(selectedHoldUserIds.filter(id => id !== u.user_id));
                                  } else {
                                    setSelectedHoldUserIds([...selectedHoldUserIds, u.user_id]);
                                  }
                                }}
                                className={`flex items-center justify-between py-2.5 px-3.5 border-0 border-b border-solid border-line cursor-pointer transition-colors ${
                                  isSelected ? 'bg-red-500/12' : 'bg-transparent hover:bg-raised'
                                }`}
                              >
                                <div className="flex items-center gap-2.5">
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    disabled={!u.can_hold}
                                    onChange={() => {}}
                                    className="cursor-pointer w-4 h-4 border border-solid border-line-strong"
                                  />
                                  <div>
                                    <div className={`text-[13.5px] font-bold ${isSelected ? 'text-red-700 dark:text-red-300' : 'text-ink'}`}>
                                      {u.emp_name || u.emp_id || 'Employee'}
                                    </div>
                                    <div className="text-xs text-muted">
                                      {u.email || u.emp_official_mail_id} {!u.can_hold ? '• Protected administrator' : ''}
                                    </div>
                                  </div>
                                </div>
                                <span className={`text-[11.5px] font-semibold py-0.5 px-2 rounded ${
                                  isSelected
                                    ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                    : 'bg-slate-500/15 text-slate-700 dark:text-slate-300'
                                }`}>
                                  {isSelected ? 'PUT ON HOLD' : (u.role || 'USER')}
                                </span>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}

                  {/* Downgrade Reason */}
                  <div className="bg-raised py-3.5 px-4 rounded-lg border border-solid border-line">
                    <label className="block text-[13px] font-bold text-ink mb-1.5">
                      DOWNGRADE REASON / AUDIT NOTE (OPTIONAL):
                    </label>
                    <input
                      type="text"
                      value={downgradeReason}
                      onChange={(e) => setDowngradeReason(e.target.value)}
                      placeholder="e.g. Client requested downsizing team / Cost optimization"
                      className="crm-saas-input w-full py-2 px-3 text-[13px] border border-solid border-line-strong"
                    />
                  </div>
                </div>
              ) : (
                <>
                  {/* Step 2: Dual Billing Modes */}
                  <div className="bg-surface p-4 rounded-lg border border-solid border-line mb-5">
                    <label className="block text-[13px] font-bold text-ink mb-2.5">
                      2. BILLING &amp; EXPANSION CONTRACT MODE:
                    </label>

                    <div className={`${styles.split} grid grid-cols-2 gap-3`}>
                      {/* Mode A */}
                      <div
                        onClick={() => handleSeatModeChange('SAME_EXPIRY')}
                        className={`border-2 border-solid rounded-lg p-3.5 cursor-pointer transition-all ${
                          seatBillingMode === 'SAME_EXPIRY'
                            ? 'border-blue-600 dark:border-blue-400 bg-blue-500/12'
                            : 'border-line bg-surface hover:border-line-strong'
                        }`}
                      >
                        <label className="flex items-center gap-1.5 font-bold text-[13.5px] text-blue-700 dark:text-blue-300 cursor-pointer">
                          <input
                            type="radio"
                            name="seat_billing_mode"
                            checked={seatBillingMode === 'SAME_EXPIRY'}
                            onChange={() => handleSeatModeChange('SAME_EXPIRY')}
                            className="border border-solid border-line-strong"
                          />
                          Mode A: Coterminous (Same Expiry)
                        </label>
                        <p className="m-0 mt-1.5 text-xs text-muted leading-snug">
                          New seats expire on current contract validity date (<strong className="text-ink tabular-nums">{seatModalTenant.subscription?.valid_until ? new Date(seatModalTenant.subscription.valid_until).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }) : 'Existing Expiry'}</strong>). Prorated for remaining days.
                        </p>
                      </div>

                      {/* Mode B */}
                      <div
                        onClick={() => handleSeatModeChange('EXTEND_VALIDITY')}
                        className={`border-2 border-solid rounded-lg p-3.5 cursor-pointer transition-all ${
                          seatBillingMode === 'EXTEND_VALIDITY'
                            ? 'border-blue-600 dark:border-blue-400 bg-blue-500/12'
                            : 'border-line bg-surface hover:border-line-strong'
                        }`}
                      >
                        <label className="flex items-center gap-1.5 font-bold text-[13.5px] text-blue-700 dark:text-blue-300 cursor-pointer">
                          <input
                            type="radio"
                            name="seat_billing_mode"
                            checked={seatBillingMode === 'EXTEND_VALIDITY'}
                            onChange={() => handleSeatModeChange('EXTEND_VALIDITY')}
                            className="border border-solid border-line-strong"
                          />
                          Mode B: Add Seats + Extend Validity
                        </label>
                        <p className="m-0 mt-1.5 text-xs text-muted leading-snug">
                          Increase seats AND extend the workspace subscription contract validity for another billing cycle.
                        </p>
                        {seatBillingMode === 'EXTEND_VALIDITY' && (
                          <div className="mt-2 flex gap-1.5">
                            {[1, 3, 6, 12].map(m => (
                              <button
                                key={m}
                                type="button"
                                onClick={(e) => { e.stopPropagation(); handleSeatMonthsChange(m); }}
                                className={`py-0.5 px-2 rounded border border-solid text-[11.5px] font-bold cursor-pointer tabular-nums transition-colors ${
                                  seatExtendMonths === m
                                    ? 'border-blue-600 bg-blue-600 text-white'
                                    : 'border-line-strong bg-surface text-ink hover:bg-raised'
                                }`}
                              >
                                +{m}M
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Step 3: Agreed Deal Price (Kitna me deal hua tha) & GST Mode */}
                  <div className="bg-raised p-4 rounded-lg border border-solid border-line mb-5">
                    <div className={`${styles.split} grid grid-cols-[1.3fr_1fr] gap-4 items-start`}>
                      <div>
                        <label className="block text-[13px] font-bold text-ink mb-1.5">
                          3. AGREED DEAL PRICE (₹):
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            value={seatDealPrice}
                            onChange={(e) => setSeatDealPrice(e.target.value)}
                            placeholder="Agreed Base Price (₹)"
                            className="crm-saas-input w-full py-2 px-3 text-base font-bold text-ink border border-solid border-line-strong tabular-nums"
                          />
                        </div>
                        <div className="text-xs text-muted mt-1.5">
                          Negotiated amount. Automatically computed, but fully editable to match your custom deal.
                        </div>
                      </div>

                      <div>
                        <label className="block text-[13px] font-bold text-ink mb-1.5">
                          GST INVOICE BILLING:
                        </label>
                        <select
                          value={seatGstType}
                          onChange={(e) => setSeatGstType(e.target.value)}
                          className="crm-saas-input w-full py-2 px-2.5 text-[13px] font-semibold border border-solid border-line-strong"
                        >
                          <option value="IGST">18% IGST (Inter-state / Default)</option>
                          <option value="CGST_SGST">9% CGST + 9% SGST (Intra-state)</option>
                          <option value="NON_GST">NON-GST (0% Tax / Commercial Bill)</option>
                        </select>

                        <div className="mt-2 text-xs text-ink bg-surface py-1.5 px-2.5 rounded border border-solid border-line tabular-nums">
                          <div className="flex justify-between">
                            <span>Subtotal:</span>
                            <strong>₹{Number(seatDealPrice || 0).toLocaleString('en-IN')}</strong>
                          </div>
                          <div className="flex justify-between">
                            <span>GST:</span>
                            <strong>
                              {seatGstType === 'NON_GST'
                                ? 'NIL (0% / Non-GST)'
                                : `₹${Math.round(Number(seatDealPrice || 0) * 0.18).toLocaleString('en-IN')} (18%)`}
                            </strong>
                          </div>
                          <div className="flex justify-between border-0 border-t border-solid border-line mt-1 pt-1 text-blue-700 dark:text-blue-300 font-extrabold">
                            <span>Total Payable:</span>
                            <span>
                              ₹{(seatGstType === 'NON_GST'
                                ? Number(seatDealPrice || 0)
                                : Math.round(Number(seatDealPrice || 0) * 1.18)
                              ).toLocaleString('en-IN')}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Step 4: Payment Details (For Paid Tax Invoice) */}
                  <div className="bg-emerald-500/12 py-3.5 px-4 rounded-lg border border-solid border-emerald-500/30 mb-5">
                    <label className="block text-[13px] font-bold text-emerald-700 dark:text-emerald-300 mb-1.5">
                      4. PAYMENT MODE &amp; TRANSACTION ID (IF RECORDING PAYMENT):
                    </label>
                    <div className={`${styles.split} grid grid-cols-[1fr_2fr] gap-2`}>
                      <select
                        value={seatPaymentMode}
                        onChange={(e) => setSeatPaymentMode(e.target.value)}
                        className="crm-saas-input py-2 px-2.5 border border-solid border-emerald-500/45 text-[13px] font-semibold"
                      >
                        <option value="UPI">UPI Transfer</option>
                        <option value="NEFT">Bank NEFT / RTGS</option>
                        <option value="Cheque">Cheque</option>
                        <option value="Cash">Cash</option>
                      </select>
                      <input
                        type="text"
                        value={seatTransactionId}
                        onChange={(e) => setSeatTransactionId(e.target.value)}
                        placeholder="UTR / Transaction Ref (e.g. UPI/62019482)"
                        className="crm-saas-input py-2 px-2.5 border border-solid border-emerald-500/45 text-[13px]"
                      />
                    </div>
                  </div>
                </>
              )}

              {/* Action Buttons */}
              <div className="flex justify-between items-center gap-3 flex-wrap border-0 border-t border-solid border-line pt-4">
                <button
                  type="button"
                  onClick={() => setSeatModalTenant(null)}
                  className="py-2 px-4 rounded-md border border-solid border-line-strong bg-transparent hover:bg-raised text-ink cursor-pointer text-[13px] font-semibold transition-colors"
                >
                  Cancel
                </button>

                {isDowngrade ? (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleProcessDowngradeSeats}
                      disabled={processingDowngrade || (excessUsers > 0 && selectedHoldUserIds.length < excessUsers)}
                      className={`py-2 px-5 rounded-md border-0 text-white font-bold text-[13.5px] inline-flex items-center gap-1.5 transition-colors ${
                        (excessUsers > 0 && selectedHoldUserIds.length < excessUsers)
                          ? 'bg-slate-400 cursor-not-allowed'
                          : 'bg-red-600 hover:bg-red-700 cursor-pointer'
                      }`}
                    >
                      <ArrowDownCircle size={15} />
                      {processingDowngrade
                        ? 'Processing Downgrade...'
                        : `Confirm Downgrade to ${targetSeats} Seats${selectedHoldUserIds.length > 0 ? ` & Hold ${selectedHoldUserIds.length} Users` : ''}`}
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2 flex-wrap">
                    {/* Quick Save */}
                    <button
                      type="button"
                      onClick={handleUpdateSeats}
                      disabled={processingSeats || processingDowngrade}
                      className="py-2 px-3.5 rounded-md border border-solid border-line-strong bg-raised hover:bg-surface text-ink font-semibold text-[13px] cursor-pointer transition-colors"
                      title="Update seat count only without generating an invoice"
                    >
                      ⚡ Quick Seats Only
                    </button>

                    {/* Generate Proforma Invoice */}
                    <button
                      type="button"
                      onClick={() => handleProcessAddonSeats('proforma')}
                      disabled={processingSeats}
                      className="crm-saas-btn-primary py-2 px-4 font-bold text-[13px] border-0 cursor-pointer inline-flex items-center gap-1"
                    >
                      <FileText size={14} />
                      {processingSeats ? 'Processing...' : 'Generate Add-on Proforma (PI)'}
                    </button>

                    {/* Record Payment & Tax Invoice */}
                    <button
                      type="button"
                      onClick={() => handleProcessAddonSeats('tax_invoice')}
                      disabled={processingSeats}
                      className="py-2 px-4 rounded-md border-0 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[13px] cursor-pointer inline-flex items-center gap-1 transition-colors"
                    >
                      <CreditCard size={14} />
                      {processingSeats ? 'Processing...' : 'Record Payment & Paid Tax Invoice'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL: CREATE NEW CLIENT TENANT WORKSPACE (MASTER ADMIN EXCLUSIVE) */}
      {showCreateTenantModal && (
        <div
          className="crm-saas-modal-backdrop z-[9999]"
          onClick={(e) => {
            if (e.target === e.currentTarget && !createLoading) setShowCreateTenantModal(false);
          }}
        >
          <div
            className={`crm-saas-modal min-w-0 ${styles.compact} p-8 w-full max-h-[90vh] overflow-y-auto transition-[max-width] duration-250 ease-out ${
              createStep === 2 ? 'max-w-[900px]' : 'max-w-[520px]'
            }`}
          >
            {/* Modal Header */}
            <div className="flex justify-between items-start mb-5 border-0 border-b border-solid border-line pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <Building size={22} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <h3 className="text-xl font-bold m-0 text-ink">
                    Client Workspace Onboarding
                  </h3>
                </div>
                <p className="text-muted text-[13px] m-0 mt-1">
                  {createStep === 1
                    ? 'Step 1 of 2: Company & Primary Administrator Details'
                    : 'Step 2 of 2: Configure Modules, Seats & Billing Terms'}
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (!createLoading) setShowCreateTenantModal(false);
                }}
                className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1 transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            {/* Error / Success Notifications */}
            {createError && (
              <div className="bg-red-500/15 text-red-700 dark:text-red-300 border border-solid border-red-500/30 py-3 px-4 rounded-lg mb-4 text-[13.5px] flex items-center gap-2">
                <AlertTriangle size={16} className="shrink-0" />
                <span>{createError}</span>
              </div>
            )}
            {createSuccess && (
              <div className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/30 py-3 px-4 rounded-lg mb-4 text-[13.5px] flex items-center gap-2">
                <CheckCircle2 size={16} className="shrink-0" />
                <span>{createSuccess}</span>
              </div>
            )}

            {createStep === 1 ? (
              <div className="flex flex-col gap-4">
                <div>
                  <label className="block text-[13.5px] font-semibold text-ink mb-1">
                    Client Company / Organization Name *
                  </label>
                  <input
                    type="text"
                    value={newCompanyName}
                    onChange={(e) => setNewCompanyName(e.target.value)}
                    placeholder="e.g. Acme Corporation Pvt Ltd"
                    className="crm-saas-input w-full py-2.5 px-4 text-sm border border-solid border-line-strong"
                  />
                </div>

                <div className={`${styles.split} grid grid-cols-2 gap-3`}>
                  <div>
                    <label className="block text-[13.5px] font-semibold text-ink mb-1">
                      Primary Administrator Full Name *
                    </label>
                    <input
                      type="text"
                      value={newAdminName}
                      onChange={(e) => setNewAdminName(e.target.value)}
                      placeholder="e.g. John Doe"
                      className="crm-saas-input w-full py-2.5 px-4 text-sm border border-solid border-line-strong"
                    />
                  </div>

                  <div>
                    <label className="block text-[13.5px] font-semibold text-ink mb-1">
                      Admin Mobile Number (Optional)
                    </label>
                    <input
                      type="tel"
                      value={newAdminMobile}
                      onChange={(e) => setNewAdminMobile(e.target.value)}
                      placeholder="9876543210"
                      className="crm-saas-input w-full py-2.5 px-4 text-sm border border-solid border-line-strong tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[13.5px] font-semibold text-ink mb-1">
                    Work Email (Login Username) *
                  </label>
                  <input
                    type="email"
                    value={newAdminEmail}
                    onChange={(e) => setNewAdminEmail(e.target.value)}
                    placeholder="admin@acmecorp.com"
                    className="crm-saas-input w-full py-2.5 px-4 text-sm border border-solid border-line-strong"
                  />
                </div>

                <div>
                  <label className="block text-[13.5px] font-semibold text-ink mb-1">
                    Initial Password *
                  </label>
                  <div className="relative">
                    <input
                      type={showNewPassword ? "text" : "password"}
                      value={newAdminPassword}
                      onChange={(e) => setNewAdminPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="crm-saas-input w-full py-2.5 pr-10 pl-4 text-sm border border-solid border-line-strong"
                    />
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setShowNewPassword(prev => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 bg-transparent border-0 cursor-pointer text-muted hover:text-ink transition-colors"
                    >
                      {showNewPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>

                <div className="flex justify-end gap-3 mt-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateTenantModal(false)}
                    className="py-2.5 px-5 rounded-lg border border-solid border-line-strong bg-transparent hover:bg-raised text-ink cursor-pointer font-semibold transition-colors"
                  >
                    Cancel
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (!newCompanyName.trim() || !newAdminName.trim() || !newAdminEmail.trim() || !newAdminPassword) {
                        setCreateError('Please enter company name, administrator name, work email and password.');
                        return;
                      }
                      if (newAdminPassword.length < 6) {
                        setCreateError('Password must be at least 6 characters long.');
                        return;
                      }
                      setCreateError(null);
                      setCreateStep(2);
                    }}
                    className="crm-saas-btn-primary py-2.5 px-6 font-bold border-0 cursor-pointer inline-flex items-center gap-1.5"
                  >
                    Next: Select Plan &amp; Modules <ArrowRight size={16} />
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <PlanPricingCalculator catalogOverride={catalog} cyclesOverride={cycles}
                  initialProcessCodes={['LEADS_WITH_CALLING']}
                  initialSeats={5}
                  initialCycle="YEARLY"
                  showHeading={true}
                  onProceed={(planData) => handleCreateClientWorkspace(planData, false)}
                  proceedButtonText={createLoading ? "Provisioning Workspace..." : "Activate Client Workspace 🚀"}
                  onSaveDraft={(planData) => handleCreateClientWorkspace(planData, true)}
                  draftButtonText={createLoading ? "Saving Draft..." : "Save as Draft 📝"}
                />

                <div className="flex justify-start mt-4">
                  <button
                    type="button"
                    onClick={() => setCreateStep(1)}
                    disabled={createLoading}
                    className="py-2 px-4 rounded-lg border border-solid border-line-strong bg-transparent hover:bg-raised text-ink cursor-pointer text-[13.5px] font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <ArrowLeft size={16} /> ← Edit Company Details
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {/* Manage Modules Modal */}
      {modulesModalTenant && (
        <div className="crm-saas-modal-backdrop z-[100000]">
          <div className="crm-saas-modal min-w-0 p-0 w-full max-w-[600px] max-h-[90vh] flex flex-col overflow-hidden">
            {/* ── Sticky Header ── */}
            <div className="shrink-0 pt-5 px-7 pb-4 border-0 border-b border-solid border-line bg-surface">
              <div className="flex justify-between items-center mb-2.5">
                <div>
                  <h3 className="text-xl font-bold m-0 text-ink flex items-center gap-1.5">
                    <Sliders size={20} className="text-indigo-600 dark:text-indigo-400 shrink-0" /> Manage Active Modules
                  </h3>
                  <p className="text-muted text-[13.5px] m-0 mt-1">
                    Company: <strong className="text-ink">{modulesModalTenant.name}</strong> ({modulesModalTenant.tenant_code})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModulesModalTenant(null)}
                  className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink transition-colors"
                >
                  <X size={20} />
                </button>
              </div>
              <p className="text-[13px] text-indigo-700 dark:text-indigo-300 bg-indigo-500/12 border border-solid border-indigo-500/25 py-2 px-3 rounded-md m-0 leading-snug">
                💡 <strong>Instant Access Control:</strong> Uncheck any module that this company does not require. The tab will immediately vanish from their navigation bar, and it will be excluded from their invoices.
              </p>
              {modulesModalError && (
                <div className="mt-2.5 py-2 px-3 rounded-md bg-red-500/15 border border-solid border-red-500/35 text-red-700 dark:text-red-300 text-[13px] font-semibold">
                  ⚠️ {modulesModalError}
                </div>
              )}
            </div>

            {/* ── Scrollable Body ── */}
            <div className="flex-1 overflow-y-auto py-5 px-7">
            <div className="flex flex-col gap-2.5 mb-6">
              {catalog.map(mod => {
                const isChecked = selectedModuleKeys.has(mod.process_code);
                const maxSeats = Math.max(1, Number(modulesModalTenant?.user_seat_limit) || 5);
                const customSeatsVal = moduleSeatOverrides[mod.process_code] ?? '';
                return (
                  <div
                    key={mod.process_code}
                    className={`flex flex-col gap-2 py-3 px-4 rounded-lg border border-solid transition-all ${
                      isChecked
                        ? 'border-indigo-600 dark:border-indigo-400 bg-indigo-500/10'
                        : 'border-line bg-surface hover:border-line-strong'
                    }`}
                  >
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => handleToggleModuleKey(mod.process_code)}
                        className="mt-1 w-4 h-4 accent-indigo-600 cursor-pointer border border-solid border-line-strong"
                      />
                      <div className="flex-1">
                        <div className="flex justify-between items-center gap-2">
                          <span className={`font-semibold text-sm ${isChecked ? 'text-indigo-700 dark:text-indigo-300' : 'text-ink'}`}>
                            {mod.display_name}
                          </span>
                          <span className="text-[11.5px] py-0.5 px-2 rounded bg-raised text-ink font-semibold whitespace-nowrap tabular-nums">
                            ₹{mod.monthly_rate_per_user}/user/mo
                          </span>
                        </div>
                        <p className="text-xs text-muted m-0 mt-1 leading-snug">
                          {mod.description}
                        </p>
                      </div>
                    </label>
                    {isChecked && (
                      <div className="flex items-center justify-between gap-2 pl-7 text-xs flex-wrap">
                        <span className="text-indigo-700 dark:text-indigo-300 font-semibold tabular-nums">
                          Licensed Users (leave blank = All {maxSeats} workspace users):
                        </span>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={1}
                            max={maxSeats}
                            value={customSeatsVal}
                            placeholder={`All (${maxSeats})`}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setModuleSeatOverrides(prev => ({ ...prev, [mod.process_code]: raw }));
                            }}
                            className="crm-saas-input w-24 py-1 px-2 border border-solid border-indigo-400/60 text-xs font-bold text-center tabular-nums"
                          />
                          {customSeatsVal !== '' && (
                            <button
                              type="button"
                              onClick={() => setModuleSeatOverrides(prev => ({ ...prev, [mod.process_code]: '' }))}
                              className="crm-saas-btn-secondary py-1 px-2 text-[11px] cursor-pointer text-muted border border-solid border-line-strong"
                            >
                              Reset All
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Outbound SMTP Server Addon Quota */}
            <div className="mt-2 mb-6 py-3.5 px-4 rounded-lg bg-raised border border-solid border-line flex flex-col gap-2.5">
              <div className="flex justify-between items-center flex-wrap gap-2">
                <div>
                  <div className="font-bold text-sm text-ink flex items-center gap-1.5">
                    <span>📧 Outbound SMTP Server Addon Quota</span>
                    {modulesModalTenant?.id === 'e7d483b2-3fcb-4eb2-9d39-e932b7bb5ff4' && (
                      <span className="text-[11px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 py-0.5 px-1.5 rounded">HQ Unlimited</span>
                    )}
                  </div>
                  <div className="text-xs text-muted">
                    Total simultaneous outbound SMTP server connections purchased &amp; allowed for this company
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSmtpLimitInput(prev => Math.max(1, prev - 1))}
                    className="w-7 h-7 rounded-md border border-solid border-line-strong bg-surface hover:bg-raised text-ink font-bold cursor-pointer transition-colors"
                  >
                    -
                  </button>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={smtpLimitInput}
                    onChange={(e) => setSmtpLimitInput(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="crm-saas-input w-[54px] text-center p-1 border border-solid border-indigo-500 font-bold text-[15px] tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setSmtpLimitInput(prev => prev + 1)}
                    className="w-7 h-7 rounded-md border border-solid border-line-strong bg-surface hover:bg-raised text-ink font-bold cursor-pointer transition-colors"
                  >
                    +
                  </button>
                </div>
              </div>
              <div className="flex gap-1.5 items-center flex-wrap">
                <span className="text-[11.5px] text-muted font-semibold">Quick Presets:</span>
                {[1, 2, 3, 5, 10].map(cnt => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => setSmtpLimitInput(cnt)}
                    className={`py-0.5 px-2 rounded text-[11.5px] border border-solid cursor-pointer tabular-nums transition-colors ${
                      smtpLimitInput === cnt
                        ? 'font-bold bg-indigo-600 text-white border-indigo-600'
                        : 'font-medium bg-surface text-muted border-line-strong hover:bg-raised'
                    }`}
                  >
                    {cnt} {cnt === 1 ? 'Server (Default)' : 'Servers'}
                  </button>
                ))}
              </div>
            </div>

            </div>{/* ── End Scrollable Body ── */}

            {/* ── Sticky Footer ── */}
            <div className="shrink-0 py-4 px-7 border-0 border-t border-solid border-line bg-surface flex justify-between items-center">
              <span className="text-[13.5px] font-semibold text-muted tabular-nums">
                {selectedModuleKeys.size} of {catalog.length} Modules Active
              </span>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setModulesModalTenant(null)}
                  className="py-2 px-4 rounded-md border border-solid border-line-strong bg-transparent hover:bg-raised text-ink cursor-pointer font-semibold text-[13.5px] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveModules}
                  disabled={savingModules}
                  className="crm-saas-btn-primary py-2 px-5 font-bold text-[13.5px] border-0 cursor-pointer"
                >
                  {savingModules ? 'Saving...' : 'Save Module Access'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Free Trial Modal */}
      {trialModalTenant && (
        <div className="crm-saas-modal-backdrop z-[100000]">
          <div className={`crm-saas-modal min-w-0 ${styles.compact} p-7 w-full max-w-[420px]`}>
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-bold m-0 text-ink flex items-center gap-1.5">
                🎁 Assign Free Trial
              </h3>
              <button
                type="button"
                onClick={() => setTrialModalTenant(null)}
                className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            <p className="text-muted text-[13.5px] m-0 mb-4">
              Company: <strong className="text-ink">{trialModalTenant.name}</strong>
            </p>

            <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
              Select Trial Duration:
            </label>
            <div className="grid grid-cols-4 gap-1.5 mb-3">
              {[1, 3, 7, 10].map(days => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setTrialDaysInput(days)}
                  className={`p-2 rounded-md border-solid font-bold text-[13.5px] cursor-pointer tabular-nums transition-colors ${
                    trialDaysInput === days
                      ? 'border-2 border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'border border-line bg-surface text-ink hover:bg-raised'
                  }`}
                >
                  {days} {days === 1 ? 'Day' : 'Days'}
                </button>
              ))}
            </div>

            <div className="mb-5">
              <label className="block text-[13px] font-semibold mb-1 text-muted">
                Or enter custom days:
              </label>
              <input
                type="number"
                min="1"
                placeholder="e.g. 15, 30"
                value={customTrialInput}
                onChange={(e) => {
                  setCustomTrialInput(e.target.value);
                  setTrialDaysInput('custom');
                }}
                className={`crm-saas-input w-full py-2 px-3 text-sm border-solid tabular-nums ${
                  trialDaysInput === 'custom' ? 'border-2 border-amber-500' : 'border border-line-strong'
                }`}
              />
            </div>

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setTrialModalTenant(null)}
                className="py-2 px-4 rounded-md border border-solid border-line-strong bg-transparent hover:bg-raised text-ink cursor-pointer font-semibold transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleGrantTrial}
                disabled={grantingTrial}
                className="py-2 px-5 rounded-md border-0 bg-amber-500 hover:bg-amber-600 text-white font-bold cursor-pointer transition-colors"
              >
                {grantingTrial ? 'Activating...' : 'Activate Free Trial 🚀'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invoice / Proforma Modal */}
      {invoiceTenant && (
        <div className="crm-saas-modal-backdrop z-[100000]">
          <div className={`crm-saas-modal min-w-0 ${styles.compact} p-8 w-full max-w-[750px] max-h-[92vh] overflow-y-auto`}>
            {/* Top Toolbar */}
            <div className="flex justify-between items-center mb-5 border-0 border-b border-solid border-line pb-3 flex-wrap gap-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setInvoiceType('proforma')}
                  className={`py-1.5 px-3.5 rounded-md border-0 font-bold text-[13.5px] cursor-pointer transition-colors ${
                    invoiceType === 'proforma'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-raised text-muted hover:text-ink'
                  }`}
                >
                  Proforma Invoice (PI)
                </button>
                <button
                  type="button"
                  onClick={() => setInvoiceType('tax_invoice')}
                  disabled={!activeInvoiceData || activeInvoiceData.status !== 'PAID'}
                  className={`py-1.5 px-3.5 rounded-md border-0 font-bold text-[13.5px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors ${
                    invoiceType === 'tax_invoice'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-raised text-muted hover:text-ink'
                  }`}
                >
                  Tax Invoice (Paid)
                </button>
              </div>

              <div className="flex gap-2 items-center flex-wrap">
                <button
                  type="button"
                  onClick={() => handleShareWhatsApp(activeInvoiceData, invoiceTenant)}
                  className="inline-flex items-center gap-1 py-1.5 px-3 rounded-md border border-solid border-emerald-600/50 bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[13px] font-bold cursor-pointer transition-colors"
                  title="Share this invoice directly to Client on WhatsApp"
                >
                  <MessageCircle size={14} /> WhatsApp Share
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const sheet = typeof document !== 'undefined' ? document.getElementById('saas-invoice-sheet') : null;
                    const printWin = sheet && typeof window !== 'undefined' ? window.open('', '_blank', 'width=920,height=1050') : null;
                    if (printWin && sheet) {
                      const clone = sheet.cloneNode(true);
                      clone.querySelectorAll('[data-no-print="true"]').forEach(el => el.remove());
                      clone.querySelectorAll('select').forEach(sel => {
                        const span = document.createElement('span');
                        span.textContent = sel.options[sel.selectedIndex]?.text || sel.value || '';
                        span.style.fontWeight = '700';
                        sel.replaceWith(span);
                      });
                      const invTitle = activeInvoiceData?.invoice_number || `${invoiceTenant?.tenant_code || 'WS'}-Invoice`;
                      const headStyles = Array.from(document.querySelectorAll('link[rel="stylesheet"],style')).map(n => n.outerHTML).join('');
                      printWin.document.open();
                      printWin.document.write(`<!doctype html><html><head><meta charset="utf-8" /><base href="${window.location.origin}/" /><title>${String(invTitle).replace(/</g, '&lt;')}</title>${headStyles}<style>@page{size:A4 portrait;margin:12mm;}*{box-sizing:border-box;max-height:none !important;}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#111827;background:#fff;}table{width:100% !important;border-collapse:collapse;}thead{display:table-header-group;}tr{page-break-inside:avoid;break-inside:avoid;}div{overflow:visible !important;}</style></head><body>${clone.outerHTML}</body></html>`);
                      printWin.document.close();
                      printWin.focus();
                      setTimeout(() => { try { printWin.print(); } catch { /* ignore */ } }, 250);
                    } else {
                      window.print();
                    }
                  }}
                  className="crm-saas-btn-secondary inline-flex items-center gap-1 py-1.5 px-3 border border-solid border-line-strong text-ink text-[13px] font-semibold cursor-pointer"
                >
                  <Printer size={14} /> Print / Save PDF
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInvoiceTenant(null);
                    setActiveInvoiceData(null);

                  }}
                  className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink transition-colors"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Printable Invoice Sheet */}
            <div id="saas-invoice-sheet" className="border border-solid border-gray-200 rounded-lg p-7 bg-neutral-50 text-gray-900 relative">
              {/* Paid Watermark Stamp */}
              {invoiceType === 'tax_invoice' && (
                <div className="absolute top-[40%] right-[15%] -rotate-20 border-4 border-solid border-emerald-600 text-emerald-600 py-1.5 px-6 text-[32px] font-black rounded-xl tracking-[4px] opacity-35 pointer-events-none uppercase">
                  PAID
                </div>
              )}

              {/* Company Header */}
              <div className="flex justify-between items-start border-0 border-b-2 border-solid border-indigo-700 pb-4 mb-5">
                <div>
                  <h2 className="text-[22px] font-extrabold text-indigo-950 m-0">{sellerProfile.company_name}</h2>
                  <div className="text-xs text-gray-500 mt-1">
                    {sellerProfile.tagline}
                  </div>
                  {(sellerProfile.cin_pan || sellerProfile.gstin) && (
                    <div className="text-xs text-gray-600 mt-0.5 tabular-nums">
                      {[sellerProfile.cin_pan ? `CIN/PAN: ${sellerProfile.cin_pan}` : '', sellerProfile.gstin ? `GSTIN: ${sellerProfile.gstin}` : ''].filter(Boolean).join(' | ')}
                    </div>
                  )}
                  {sellerProfile.address && (
                    <div className="text-xs text-gray-600">
                      Registered Office: {sellerProfile.address}
                    </div>
                  )}
                  {(sellerProfile.support_email || sellerProfile.support_phone) && (
                    <div className="text-xs text-gray-600 tabular-nums">
                      {[sellerProfile.support_email, sellerProfile.support_phone].filter(Boolean).join(' • ')}
                    </div>
                  )}
                </div>

                <div className="text-right">
                  <span className={`inline-block py-1.5 px-3 rounded-md text-[13.5px] font-extrabold border border-solid ${
                    invoiceGstMode === 'NON_GST'
                      ? (invoiceType === 'tax_invoice' ? 'bg-sky-100 text-sky-700 border-sky-300' : 'bg-slate-100 text-slate-700 border-slate-300')
                      : (invoiceType === 'tax_invoice' ? 'bg-emerald-100 text-emerald-800 border-emerald-300' : 'bg-amber-100 text-amber-800 border-amber-300')
                  }`}>
                    {invoiceGstMode === 'NON_GST'
                      ? (invoiceType === 'tax_invoice' ? 'COMMERCIAL INVOICE (NON-GST)' : 'PROFORMA BILL (NON-GST)')
                      : (invoiceType === 'tax_invoice' ? 'TAX INVOICE' : 'PROFORMA INVOICE')}
                  </span>
                  <div className="text-[13px] font-bold mt-1.5 text-gray-900 tabular-nums">
                    {activeInvoiceData?.invoice_number
                      ? `#${activeInvoiceData.invoice_number}`
                      : (invoiceType === 'tax_invoice' ? `DRAFT INV (${invoiceTenant.tenant_code || 'WS'})` : `DRAFT PROFORMA (${invoiceTenant.tenant_code || 'WS'})`)}
                  </div>
                  <div className="text-xs text-gray-500 tabular-nums">
                    Date: {activeInvoiceData?.created_at
                      ? new Date(activeInvoiceData.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })
                      : new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })}
                  </div>
                </div>
              </div>

              {/* Billed To */}
              <div className="grid grid-cols-2 gap-4 mb-5 text-[13px]">
                <div className="bg-white p-3 rounded-md border border-solid border-gray-200">
                  <div className="font-bold text-gray-700 uppercase text-[11.5px] mb-1">
                    BILLED TO (CLIENT):
                  </div>
                  <div className="font-bold text-[15px] text-gray-900">{invoiceTenant.name}</div>
                  <div className="text-gray-600">Workspace Code: <code>{invoiceTenant.tenant_code}</code></div>
                  <div className="text-gray-600">Admin Email: {invoiceTenant.primary_contact_email}</div>
                  <div className="text-gray-600 tabular-nums">
                    User Seats Allowed: {activeInvoiceData ? (
                      <span><strong>{activeInvoiceData.total_seats || invoiceTenant.user_seat_limit} Users</strong> {activeInvoiceData.additional_seats > 0 && <span className="text-emerald-600 font-bold">(+{activeInvoiceData.additional_seats} Users Added)</span>}</span>
                    ) : (
                      <span><strong>{invoiceTenant.user_seat_limit} Users</strong></span>
                    )}
                  </div>
                </div>

                <div className="bg-white p-3 rounded-md border border-solid border-gray-200">
                  <div className="font-bold text-gray-700 uppercase text-[11.5px] mb-1">
                    SUBSCRIPTION PERIOD &amp; STATUS:
                  </div>
                  <div className="text-gray-900 tabular-nums">
                    Cycle / Term: <strong>{activeInvoiceData?.months_added ? `${activeInvoiceData.months_added} Month${activeInvoiceData.months_added > 1 ? 's' : ''}` : (!activeInvoiceData ? `${payMonths} Month${payMonths > 1 ? 's' : ''}` : (invoiceTenant.subscription?.billing_cycle || 'YEARLY'))}</strong>
                  </div>
                  <div className="text-gray-600 tabular-nums">
                    Subscription Start:{' '}
                    <strong>
                      {invoiceMeta.startDate
                        ? new Date(invoiceMeta.startDate).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })
                        : 'N/A'}
                    </strong>
                  </div>
                  <div className="text-gray-600 tabular-nums">
                    Subscription End:{' '}
                    <strong>
                      {invoiceMeta.endDate
                        ? new Date(invoiceMeta.endDate).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })
                        : 'N/A'}
                    </strong>
                  </div>
                  <div className="mt-1">
                    Status: <span className={`font-bold ${invoiceType === 'tax_invoice' ? 'text-emerald-600' : 'text-amber-600'}`}>
                      {invoiceType === 'tax_invoice' ? 'PAID & ACTIVE' : (activeInvoiceData?.status || invoiceTenant.subscription?.status || 'PENDING')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Itemized Table */}
              <SaasDataTable id="invoice-v2" paginate={false} hideToggle={true}><table className="w-full border-collapse text-[13px] mb-5 bg-white text-gray-900">
                <thead>
                  <tr className="bg-gray-100 border-0 border-b border-solid border-gray-300 text-left">
                    <th className="py-2.5 px-3 w-[235px]">Item / Module Description</th>
                    <th className="py-2.5 px-2 w-[75px] text-center whitespace-nowrap">Seats</th>
                    <th className="py-2.5 px-2.5 w-[135px] text-right whitespace-nowrap">Agreed Amount</th>
                    <th className="py-2.5 px-2.5 w-[110px] text-right whitespace-nowrap">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {activeInvoiceData ? (
                    Array.isArray(activeInvoiceData.line_items) && activeInvoiceData.line_items.length > 0 ? (
                      <>
                        {activeInvoiceData.line_items.map((li, idx) => (
                          <tr key={li.module_key || idx} className="border-0 border-b border-solid border-gray-100">
                            <td className="py-2 px-3">
                              <div className="font-bold text-indigo-950">{li.display_name || li.module_key}</div>
                              <div className="text-[11.5px] text-gray-500 tabular-nums">
                                {li.days_remaining
                                  ? `${li.seats} users × ₹${Number(li.rate_per_user || 0)}/mo × ${li.days_remaining}/30 days`
                                  : `${li.seats} users × ₹${Number(li.rate_per_user || 0)}/mo × ${li.months || 12} mo${li.discount_percent ? ` (-${li.discount_percent}% disc)` : ''}`}
                              </div>
                            </td>
                            <td className="py-2 px-2 text-center font-bold text-blue-600 tabular-nums">
                              {li.seats}
                            </td>
                            <td className="py-2 px-2.5 text-right tabular-nums">
                              ₹{Number(li.rate_per_user || 0).toLocaleString('en-IN')}/u/mo
                            </td>
                            <td className="py-2 px-2.5 text-right font-bold tabular-nums">
                              ₹{Number(li.net_amount || 0).toLocaleString('en-IN')}
                            </td>
                          </tr>
                        ))}
                        {activeInvoiceData.pricing_basis && (
                          <tr className="bg-slate-50">
                            <td colSpan={4} className="py-2 px-3 text-[11.5px] text-indigo-700 font-semibold">
                              Calculation Basis: {activeInvoiceData.pricing_basis}
                            </td>
                          </tr>
                        )}
                      </>
                    ) : (
                      <tr className="border-0 border-b border-solid border-gray-100">
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-indigo-950">
                            {activeInvoiceData.description || 'Add-on User Seats Expansion'}
                          </div>
                          <div className="text-xs text-gray-500 mt-0.5">
                            {activeInvoiceData.category === 'RENEWAL_PAYMENT' || activeInvoiceData.category === 'RENEWAL_PROFORMA'
                              ? (() => {
                                  const tenantMatch = tenants.find(t => t.id === (activeInvoiceData.tenant_id || invoiceTenant?.id)) || invoiceTenant;
                                  const entList = tenantMatch?.entitlements || [];
                                  const hasCombo = entList.includes('LEADS_WITH_CALLING');
                                  const modNames = entList
                                    .filter(k => !(hasCombo && (k === 'LEADS_ONLY' || k === 'CALLING_STANDALONE')))
                                    .map(k => catalog.find(p => p.process_code === k)?.display_name)
                                    .filter(Boolean);
                                  return `Subscription renewal for ${activeInvoiceData.months_added || 12} months${modNames.length ? ` • Modules: ${modNames.join(', ')}` : ''}`;
                                })()
                              : activeInvoiceData.category === 'ADDON_MODULE'
                                ? `Add-on module license for ${activeInvoiceData.requested_users || activeInvoiceData.total_seats || invoiceTenant.user_seat_limit} user(s)`
                                : activeInvoiceData.billing_mode === 'EXTEND_VALIDITY'
                                  ? `Seat limit expansion (+${activeInvoiceData.additional_seats} seats) with ${activeInvoiceData.months_added || 12} months validity extension`
                                  : `Coterminous prorated seat expansion (+${activeInvoiceData.additional_seats} seats, valid till current contract expiry)`}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-blue-600 tabular-nums">
                          {activeInvoiceData.category === 'RENEWAL_PAYMENT' || activeInvoiceData.category === 'RENEWAL_PROFORMA'
                            ? `${activeInvoiceData.total_seats || invoiceTenant.user_seat_limit} Seats`
                            : activeInvoiceData.category === 'ADDON_MODULE'
                              ? `${activeInvoiceData.requested_users || activeInvoiceData.total_seats || invoiceTenant.user_seat_limit} Users`
                              : `${(activeInvoiceData.additional_seats > 0 ? '+' : '') + (activeInvoiceData.additional_seats || 0)} Seats`}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          ₹{Number(activeInvoiceData.amount || 0).toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                          ₹{Number(activeInvoiceData.amount || 0).toLocaleString('en-IN')}
                        </td>
                      </tr>
                    )
                  ) : (() => {
                    const enabledKeys = new Set(invoiceTenant.entitlements || []);
                    const hasCombo = enabledKeys.has('LEADS_WITH_CALLING');
                    const discPct = Number(invoiceMeta.discountPercent ?? payDiscountPct ?? 0);
                    const detailMap = new Map((invoiceTenant.entitlement_details || []).map(d => [d.module_key, d]));
                    const previewMods = (catalog || []).filter(p =>
                      enabledKeys.has(p.process_code) &&
                      p.is_active !== false &&
                      !SAAS_INTERNAL_KEYS.has(p.process_code) &&
                      !(hasCombo && (p.process_code === 'LEADS_ONLY' || p.process_code === 'CALLING_STANDALONE'))
                    );
                    if (previewMods.length === 0) {
                      return (
                        <tr className="border-0 border-b border-solid border-gray-100">
                          <td className="py-2.5 px-3">Subscription renewal ({payMonths} months)</td>
                          <td className="py-2.5 px-3 text-center tabular-nums">{invoiceTenant.user_seat_limit || 5}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums">₹{invoiceTotals.amount.toLocaleString('en-IN')}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums">₹{invoiceTotals.amount.toLocaleString('en-IN')}</td>
                        </tr>
                      );
                    }
                    return (
                      <>
                        {previewMods.map(p => {
                          const rate = Number(invoiceTenant.module_rates?.[p.process_code] ?? p.monthly_rate_per_user ?? 0);
                          const seats = detailMap.get(p.process_code)?.licensed_seats || invoiceTenant.user_seat_limit || 5;
                          const net = Math.round(rate * seats * payMonths * (1 - discPct / 100) * 100) / 100;
                          return (
                            <tr key={p.process_code} className="border-0 border-b border-solid border-gray-100">
                              <td className="py-2 px-3">
                                <div className="font-bold text-indigo-950">{p.display_name}</div>
                                <div className="text-[11.5px] text-gray-500 tabular-nums">
                                  {seats} users × ₹{rate}/mo × {payMonths} mo{discPct ? ` (-${discPct}% disc)` : ''}
                                </div>
                              </td>
                              <td className="py-2 px-2 text-center font-bold text-blue-600 tabular-nums">{seats}</td>
                              <td className="py-2 px-2.5 text-right tabular-nums">₹{rate.toLocaleString('en-IN')}/u/mo</td>
                              <td className="py-2 px-2.5 text-right font-bold tabular-nums">₹{net.toLocaleString('en-IN')}</td>
                            </tr>
                          );
                        })}
                        <tr className="bg-slate-50">
                          <td colSpan={4} className="py-2 px-3 text-[11.5px] text-indigo-700 font-semibold tabular-nums">
                            Calculation Basis: {previewMods.length} Active Modules • {payMonths} Month{payMonths > 1 ? 's' : ''}{discPct > 0 ? ` • ${discPct}% Discount` : ''}
                          </td>
                        </tr>
                      </>
                    );
                  })()}
                </tbody>
              </table></SaasDataTable>

              {/* Totals & Bank Details */}
              <div className="grid grid-cols-[1.2fr_0.8fr] gap-4 text-[13px]">
                <div className="bg-gray-50 p-3 rounded-md border border-solid border-gray-200">
                  <div className="flex justify-between items-center mb-1">
                    <span className="font-bold text-gray-700 text-xs">
                      🏦 BANK TRANSFER / UPI DETAILS FOR PAYMENT:
                    </span>
                    <button
                      type="button"
                      data-no-print="true"
                      onClick={() => {
                        setSellerDraft({ ...sellerProfile });
                        setSellerError(null);
                        setShowSellerModal(true);
                      }}
                      className="bg-transparent border-0 p-0 text-[11.5px] font-bold text-indigo-700 cursor-pointer underline"
                    >
                      Edit
                    </button>
                  </div>
                  {(sellerProfile.account_name || sellerProfile.bank_name || sellerProfile.account_number || sellerProfile.ifsc_code || sellerProfile.upi_vpa) ? (
                    <>
                      {sellerProfile.account_name && <div>Account Name: <strong>{sellerProfile.account_name}</strong></div>}
                      {sellerProfile.bank_name && <div>Bank Name: <strong>{sellerProfile.bank_name}</strong></div>}
                      {sellerProfile.account_number && <div className="tabular-nums">Account No: <strong>{sellerProfile.account_number}</strong></div>}
                      {sellerProfile.ifsc_code && <div className="tabular-nums">IFSC Code: <strong>{sellerProfile.ifsc_code}</strong></div>}
                      {sellerProfile.upi_vpa && <div>UPI VPA: <strong>{sellerProfile.upi_vpa}</strong></div>}
                    </>
                  ) : (
                    <div className="text-amber-700 text-xs font-semibold">
                      Receiving Bank / UPI details not configured yet. Click &quot;Edit&quot; or open Master Invoices → Seller &amp; Bank Details.
                    </div>
                  )}
                </div>

                <div className="bg-white p-3 rounded-md border border-solid border-gray-200 text-right tabular-nums">
                  {/* Tax Mode Selector */}
                  <div className="flex justify-end items-center gap-1.5 mb-2.5">
                    <span className="text-[11.5px] font-bold text-slate-600">Billing Mode:</span>
                    <select
                      value={invoiceGstMode}
                      disabled={!!activeInvoiceData}
                      onChange={(e) => setInvoiceGstMode(e.target.value)}
                      className={`py-0.5 px-2 text-xs font-bold rounded border border-solid border-slate-300 bg-slate-50 cursor-pointer ${
                        invoiceGstMode === 'NON_GST' ? 'text-sky-700' : 'text-slate-800'
                      }`}
                    >
                      <option value="IGST">18% IGST (Inter-state)</option>
                      <option value="CGST_SGST">9% CGST + 9% SGST (Intra-state)</option>
                      <option value="NON_GST">NON-GST (0% Commercial Bill)</option>
                    </select>
                  </div>

                  <div className="flex justify-between py-0.5">
                    <span className="text-gray-500">Gross Price (List Total):</span>
                    <span>₹{Number(invoiceMeta.grossAmount || invoiceTotals.amount).toLocaleString('en-IN')}</span>
                  </div>

                  <div className={`flex justify-between py-0.5 ${
                    invoiceMeta.discountAmount > 0 ? 'text-emerald-600 font-bold' : 'text-slate-500 font-medium'
                  }`}>
                    <span>Discount ({invoiceMeta.discountPercent || 0}%):</span>
                    <span>- ₹{Number(invoiceMeta.discountAmount || 0).toLocaleString('en-IN')}</span>
                  </div>

                  <div className="flex justify-between pb-0.5 border-0 border-t border-dashed border-slate-200 mt-0.5 pt-1">
                    <span className="text-gray-700 font-semibold">Taxable Subtotal (Net):</span>
                    <span className="font-bold">₹{invoiceTotals.amount.toLocaleString('en-IN')}</span>
                  </div>

                  {invoiceGstMode === 'NON_GST' ? (
                    <div className="flex justify-between py-0.5 text-xs text-sky-600">
                      <span className="font-semibold">GST (Non-GST / Commercial):</span>
                      <span className="font-bold">NIL (₹0)</span>
                    </div>
                  ) : invoiceGstMode === 'CGST_SGST' ? (
                    <>
                      <div className="flex justify-between py-0.5 text-xs">
                        <span className="text-gray-500">CGST (9% Intra-state):</span>
                        <span>₹{invoiceTotals.cgst.toLocaleString('en-IN')}</span>
                      </div>
                      <div className="flex justify-between py-0.5 text-xs">
                        <span className="text-gray-500">SGST (9% Intra-state):</span>
                        <span>₹{invoiceTotals.sgst.toLocaleString('en-IN')}</span>
                      </div>
                    </>
                  ) : (
                    <div className="flex justify-between py-0.5">
                      <span className="text-gray-500">IGST (18% Inter-state):</span>
                      <span>₹{(invoiceTotals.tax_amount).toLocaleString('en-IN')}</span>
                    </div>
                  )}

                  <div className="flex justify-between py-1.5 border-0 border-t-2 border-solid border-gray-900 mt-1 font-extrabold text-[15px] text-indigo-950">
                    <span>Grand Total:</span>
                    <span>
                      ₹{(invoiceTotals.total_payable
                      ).toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Issue Saved Proforma OR Record Payment Confirmation Form for Super Admin */}
            {invoiceType === 'proforma' && (!activeInvoiceData || activeInvoiceData.status === 'PENDING') && (
              <div className="mt-5 flex flex-col gap-3">
                {!activeInvoiceData && (
                  <div className="py-3.5 px-4 bg-indigo-500/12 rounded-lg border border-solid border-indigo-500/30 flex flex-wrap justify-between items-center gap-3">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <div>
                        <label className="block text-[11.5px] font-bold text-indigo-700 dark:text-indigo-300">Renewal Duration</label>
                        <select
                          value={payMonths}
                          onChange={(e) => {
                            const nextMonths = Number(e.target.value) || 12;
                            const nextBrk = estimateTenantRenewalBreakdown(invoiceTenant, nextMonths);
                            setPayMonths(nextMonths);
                            setPayDiscountPct(nextBrk.discountPercent);
                            setPayAmount(nextBrk.netAmount);
                          }}
                          className="crm-saas-input py-1.5 px-2.5 border border-solid border-indigo-400/60 text-[13px] font-semibold"
                        >
                          <option value={1}>1 Month (Monthly)</option>
                          <option value={3}>3 Months (Quarterly)</option>
                          <option value={6}>6 Months (Half-Yearly)</option>
                          <option value={12}>12 Months (Yearly)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11.5px] font-bold text-indigo-700 dark:text-indigo-300">Discount (%)</label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.5"
                          value={payDiscountPct}
                          onChange={(e) => {
                            const rawPct = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                            setPayDiscountPct(rawPct);
                            const gross = draftBrk.grossAmount;
                            if (gross > 0) {
                              setPayAmount(Math.round(gross * (1 - rawPct / 100) * 100) / 100);
                            }
                          }}
                          className="crm-saas-input w-[82px] py-1.5 px-2 border border-solid border-indigo-400/60 text-[13px] font-bold tabular-nums"
                        />
                      </div>
                      <div className="text-xs text-indigo-700 dark:text-indigo-300">
                        Save official <strong>Pending Proforma Invoice (PI)</strong> to client&apos;s billing ledger without extending validity yet.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleIssueRenewalProforma}
                      disabled={issuingProforma || !(Number(payAmount) > 0)}
                      className={`py-2 px-4 rounded-md border-0 text-white font-bold text-[13px] whitespace-nowrap transition-colors ${
                        !(Number(payAmount) > 0)
                          ? 'bg-slate-400 cursor-not-allowed'
                          : 'bg-indigo-600 hover:bg-indigo-700 cursor-pointer'
                      }`}
                    >
                      {issuingProforma ? 'Saving PI...' : 'Save & Issue Proforma Invoice (PI)'}
                    </button>
                  </div>
                )}

                <div className="p-4 bg-emerald-500/12 rounded-lg border border-solid border-emerald-500/30">
                  <h4 className="m-0 mb-2 text-sm text-emerald-700 dark:text-emerald-300 font-bold flex items-center gap-1.5">
                    <Sparkles size={16} /> Mark Payment Received &amp; Generate Official Tax Invoice
                  </h4>
                  <div className={`${styles.split} grid grid-cols-[1fr_1fr_1fr_auto] gap-2 items-end`}>
                    <div>
                      <label className="block text-xs font-semibold text-emerald-700 dark:text-emerald-300">Paid Amount (₹) *</label>
                      <input
                        type="number"
                        min="1"
                        value={payAmount}
                        disabled={!!activeInvoiceData}
                        onChange={(e) => {
                          const rawVal = e.target.value;
                          setPayAmount(rawVal);
                          const num = Number(rawVal);
                          if (draftBrk.grossAmount > 0 && Number.isFinite(num) && num >= 0) {
                            setPayDiscountPct(num < draftBrk.grossAmount ? Math.round(((draftBrk.grossAmount - num) / draftBrk.grossAmount) * 10000) / 100 : 0);
                          }
                        }}
                        placeholder="Amount (> 0)"
                        className="crm-saas-input w-full py-1.5 px-2.5 border border-solid border-emerald-500/45 text-[13.5px] tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-emerald-700 dark:text-emerald-300">Payment Mode</label>
                      <select
                        value={payMode}
                        onChange={(e) => setPayMode(e.target.value)}
                        className="crm-saas-input w-full py-1.5 px-2.5 border border-solid border-emerald-500/45 text-[13.5px]"
                      >
                        <option value="UPI">UPI Transfer</option>
                        <option value="NEFT">Bank NEFT / RTGS</option>
                        <option value="Cheque">Cheque</option>
                        <option value="Cash">Cash</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-emerald-700 dark:text-emerald-300">UTR / Transaction ID *</label>
                      <input
                        type="text"
                        value={payUtr}
                        onChange={(e) => setPayUtr(e.target.value)}
                        placeholder="e.g. UPI/6284910294"
                        className="crm-saas-input w-full py-1.5 px-2.5 border border-solid border-emerald-500/45 text-[13.5px]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleRecordPayment}
                      disabled={recordingPay || !(Number(payAmount) > 0) || !payUtr.trim()}
                      className={`py-2 px-4 rounded-md border-0 text-white font-bold text-[13px] whitespace-nowrap transition-colors ${
                        (!(Number(payAmount) > 0) || !payUtr.trim())
                          ? 'bg-slate-400 cursor-not-allowed'
                          : 'bg-emerald-600 hover:bg-emerald-700 cursor-pointer'
                      }`}
                      title={!(Number(payAmount) > 0) || !payUtr.trim() ? 'Paid Amount > ₹0 and UTR / Reference are mandatory' : 'Record payment and extend validity'}
                    >
                      {recordingPay ? 'Processing...' : 'Confirm & Generate Tax Invoice'}
                    </button>
                  </div>
                  {(!(Number(payAmount) > 0) || !payUtr.trim()) && (
                    <div className="mt-2 text-xs text-emerald-700 dark:text-emerald-300">
                      Safety lock: Both <strong>Paid Amount (&gt; ₹0)</strong> and a valid <strong>UTR / Transaction ID</strong> are required to mark paid and extend validity.
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Tenant Billing History Ledger */}
      {historyModalTenant && (
        <div className="crm-saas-modal-backdrop z-[100000]">
          <div className={`crm-saas-modal min-w-0 ${styles.compact} p-7 w-full max-w-[850px] max-h-[90vh] overflow-y-auto`}>
            <div className="flex justify-between items-center mb-5 border-0 border-b border-solid border-line pb-3">
              <div>
                <h3 className="m-0 text-lg font-extrabold text-ink flex items-center gap-2">
                  <FolderClock size={20} className="text-sky-600 dark:text-sky-400 shrink-0" />
                  Subscription &amp; Invoicing Billing Ledger
                </h3>
                <p className="m-0 mt-1 text-[13px] text-muted tabular-nums">
                  Company: <strong className="text-ink">{historyModalTenant.name}</strong> (<code>{historyModalTenant.tenant_code}</code>) | Seats Limit: <strong className="text-ink">{historyModalTenant.user_seat_limit} Users</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryModalTenant(null)}
                className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            {loadingHistory ? (
              <div className="text-center p-10 text-muted">
                Loading billing history...
              </div>
            ) : billingHistoryList.length === 0 ? (
              <div className="text-center p-10 text-muted">
                No invoices generated yet for this workspace.
              </div>
            ) : (
              <SaasDataTable id="history" label="Billing history"><table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="bg-raised border-0 border-b border-solid border-line text-left">
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Invoice #</th>
                    <th className="py-2.5 px-3">Description &amp; Scope</th>
                    <th className="py-2.5 px-3 text-right">Amount</th>
                    <th className="py-2.5 px-3 text-center">Status</th>
                    <th className="py-2.5 px-3 text-center">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {billingHistoryList.map(inv => {
                    const statusUpper = String(inv.status || '').toUpperCase();
                    const isPaid = statusUpper === 'PAID';
                    const isVoid = statusUpper === 'VOID' || statusUpper === 'CANCELLED';
                    const isLog = ['TRIAL_LOG', 'LOGGED', 'COMPLETED'].includes(statusUpper);
                    const isAddon = inv.category === 'ADDON_SEATS';
                    const dStr = inv.created_at ? new Date(inv.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) : '—';
                    return (
                      <tr key={inv.id || inv.invoice_number} className={`border-0 border-b border-solid border-line ${isVoid ? 'opacity-65' : ''}`}>
                        <td className="py-2.5 px-3 text-muted tabular-nums">{dStr}</td>
                        <td className={`py-2.5 px-3 font-bold tabular-nums ${isVoid ? 'text-red-700 dark:text-red-400' : 'text-ink'}`}>
                          <code>{inv.invoice_number}</code>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-ink">{inv.description || (isAddon ? 'Add-on Seats Expansion' : 'Workspace Subscription')}</div>
                          {inv.days_added > 0 && (
                            <span className="text-[11px] bg-amber-500/15 text-amber-700 dark:text-amber-300 py-0.5 px-1.5 rounded font-semibold mr-1 tabular-nums">
                              +{inv.days_added} Days Trial
                            </span>
                          )}
                          {isAddon && (
                            <span className="text-[11px] bg-blue-500/15 text-blue-700 dark:text-blue-300 py-0.5 px-1.5 rounded font-semibold tabular-nums">
                              +{inv.additional_seats} Seats (Total: {inv.total_seats})
                            </span>
                          )}
                          {isVoid && inv.void_reason && (
                            <div className="text-[11px] text-red-600 dark:text-red-400 mt-0.5">{inv.void_reason}</div>
                          )}
                          {inv.gst_type === 'NON_GST' && !isLog && (
                            <span className="text-[11px] bg-sky-500/15 text-sky-700 dark:text-sky-300 py-0.5 px-1.5 rounded font-bold ml-1">
                              Non-GST
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-ink tabular-nums">
                          ₹{Number(inv.gst_type === 'NON_GST' ? (inv.amount || 0) : (inv.total_payable || Math.round((inv.amount || 0) * 1.18))).toLocaleString('en-IN')}
                          <div className="text-[11px] text-muted font-normal">
                            (Base: ₹{Number(inv.amount || 0).toLocaleString('en-IN')})
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className={`py-0.5 px-2 rounded-xl text-[11.5px] font-bold ${
                            isVoid
                              ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                              : isPaid
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : isLog
                                  ? 'bg-slate-500/15 text-slate-700 dark:text-slate-300'
                                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          }`}>
                            {statusUpper === 'CANCELLED' ? 'CANCELLED' : isVoid ? 'VOID' : isPaid ? 'PAID' : statusUpper === 'TRIAL_LOG' ? 'TRIAL LOG' : isLog ? 'LOGGED' : 'PENDING'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleViewHistoricalInvoice(inv)}
                              className="py-1 px-2.5 rounded-md border border-solid border-line-strong bg-raised hover:bg-surface text-ink text-xs font-semibold cursor-pointer inline-flex items-center gap-1 transition-colors"
                              title="View printable invoice"
                            >
                              <Eye size={12} /> View
                            </button>
                            {statusUpper === 'PENDING' && (
                              <button
                                type="button"
                                onClick={() => handleCancelMasterProforma(historyModalTenant?.id, inv.invoice_number)}
                                className="py-1 px-2 rounded-md border border-solid border-red-500/35 bg-red-500/12 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-[11.5px] font-semibold cursor-pointer transition-colors"
                                title="Cancel pending proforma"
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></SaasDataTable>
            )}

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setHistoryModalTenant(null)}
                className="py-2 px-5 rounded-md border border-solid border-line-strong bg-raised hover:bg-surface text-ink cursor-pointer font-semibold transition-colors"
              >
                Close Ledger
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Centered Soft Delete Confirmation Modal */}
      {deleteConfirmTenant && (
        <div className="crm-saas-modal-backdrop z-[100000]">
          <div className={`crm-saas-modal min-w-0 ${styles.compact} p-8 w-full max-w-[480px]`}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-[42px] h-[42px] rounded-full bg-red-500/15 flex items-center justify-center text-red-600 dark:text-red-400 shrink-0">
                <Trash2 size={22} />
              </div>
              <div>
                <h3 className="text-lg font-bold m-0 text-ink">
                  Move to Deleted Archive?
                </h3>
                <p className="m-0 mt-1 text-[13px] text-muted">
                  Workspace: <strong className="text-ink">{deleteConfirmTenant.name}</strong> ({deleteConfirmTenant.tenant_code})
                </p>
              </div>
            </div>

            <div className="bg-amber-500/12 border border-solid border-amber-500/35 rounded-lg py-3.5 px-4 mb-5 text-[13px] text-amber-800 dark:text-amber-200 leading-relaxed">
              📦 <strong>90-Day Safe Retention:</strong> This workspace will be deactivated and moved to the <strong>Deleted Archive</strong> tab for 1 to 3 months. No data will be lost, and you can restore it anytime with a single click.
            </div>

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteConfirmTenant(null)}
                disabled={deletingWorkspace}
                className="py-2.5 px-4 rounded-lg border border-solid border-line-strong bg-transparent hover:bg-raised text-ink cursor-pointer font-semibold text-[13.5px] transition-colors"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleSoftDelete}
                disabled={deletingWorkspace}
                className="py-2.5 px-5 rounded-lg border-0 bg-red-600 hover:bg-red-700 text-white font-bold text-[13.5px] cursor-pointer inline-flex items-center gap-1.5 transition-colors"
              >
                {deletingWorkspace ? 'Archiving...' : 'Move to Deleted Archive 🗑️'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Centered Permanent Delete Confirmation Modal */}
      {permanentDeleteConfirmTenant && (
        <div className="crm-saas-modal-backdrop z-[100000]">
          <div className={`crm-saas-modal min-w-0 ${styles.compact} p-8 w-full max-w-[480px] border border-solid border-red-500/40`}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-[42px] h-[42px] rounded-full bg-red-500/15 flex items-center justify-center text-red-700 dark:text-red-400 shrink-0">
                <AlertTriangle size={22} />
              </div>
              <div>
                <h3 className="text-lg font-bold m-0 text-red-700 dark:text-red-400">
                  Permanent Deletion Warning
                </h3>
                <p className="m-0 mt-1 text-[13px] text-muted">
                  Workspace: <strong className="text-ink">{permanentDeleteConfirmTenant.name}</strong> ({permanentDeleteConfirmTenant.tenant_code})
                </p>
              </div>
            </div>

            <div className="bg-red-500/12 border border-solid border-red-500/35 rounded-lg py-3.5 px-4 mb-5 text-[13px] text-red-700 dark:text-red-300 leading-relaxed">
              ⚠️ <strong>Irreversible Action:</strong> This workspace, its subscriptions, and entitlements will be <strong>permanently deleted</strong> from the database. This cannot be undone.
            </div>

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setPermanentDeleteConfirmTenant(null)}
                disabled={deletingWorkspace}
                className="py-2.5 px-4 rounded-lg border border-solid border-line-strong bg-transparent hover:bg-raised text-ink cursor-pointer font-semibold text-[13.5px] transition-colors"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handlePermanentDelete}
                disabled={deletingWorkspace}
                className="py-2.5 px-5 rounded-lg border-0 bg-red-800 hover:bg-red-900 text-white font-bold text-[13.5px] cursor-pointer transition-colors"
              >
                {deletingWorkspace ? 'Deleting...' : 'Delete Permanently ❌'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Centered Validity & Status Editor Modal (Revert Accidental Extensions / Fix Expiry) */}
      {editValidityTenant && (
        <div className="crm-saas-modal-backdrop z-[100000]">
          <div className={`crm-saas-modal min-w-0 ${styles.compact} p-8 w-full max-w-[460px]`}>
            <div className="flex justify-between items-start mb-5">
              <div>
                <h3 className="text-lg font-bold m-0 flex items-center gap-1.5 text-ink">
                  <Edit3 size={18} className="text-indigo-600 dark:text-indigo-400 shrink-0" /> Expiry Date &amp; Status Editor
                </h3>
                <p className="m-0 mt-1 text-[13px] text-muted">
                  Company: <strong className="text-ink">{editValidityTenant.name}</strong> ({editValidityTenant.tenant_code})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditValidityTenant(null)}
                className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            {validityError && (
              <div className="bg-red-500/15 border border-solid border-red-500/35 text-red-700 dark:text-red-300 py-2.5 px-3.5 rounded-lg mb-4 text-[13.5px] flex items-center gap-1.5">
                <AlertTriangle size={16} className="shrink-0" />
                <span>{validityError}</span>
              </div>
            )}

            <div className="mb-5">
              <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                Exact Expiry Date (YYYY-MM-DD):
              </label>
              <input
                type="date"
                value={inputValidityDate}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setInputValidityDate(nextDate);
                  if (
                    nextDate &&
                    nextDate > saasDateKey(new Date()) &&
                    (inputValidityStatus === 'EXPIRED' || inputValidityStatus === 'SUSPENDED')
                  ) {
                    const isTrialCycle = String(editValidityTenant?.subscription?.billing_cycle || '').startsWith('TRIAL');
                    setInputValidityStatus(isTrialCycle ? 'TRIAL' : 'ACTIVE');
                  }
                }}
                className="crm-saas-input w-full py-2.5 px-3.5 text-[15px] font-semibold text-ink border border-solid border-line-strong tabular-nums"
              />
            </div>

            {/* Quick Presets to easily revert or advance */}
            <label className="block text-xs font-semibold text-muted mb-1.5">
              Quick Presets (Click to set):
            </label>
            <div className="grid grid-cols-3 gap-1.5 mb-5">
              {[
                { label: 'Today', days: 0 },
                { label: '7 Days (Trial)', days: 7 },
                { label: '14 Days', days: 14 },
                { label: '1 Month', days: 30 },
                { label: '6 Months', days: 180 },
                { label: '1 Year', days: 365 }
              ].map(preset => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    const d = new Date();
                    d.setDate(d.getDate() + preset.days);
                    setInputValidityDate(saasDateKey(d));
                    if (preset.days > 0) {
                      if (preset.days === 7) {
                        setInputValidityStatus('TRIAL');
                      } else if (inputValidityStatus === 'EXPIRED' || inputValidityStatus === 'SUSPENDED') {
                        setInputValidityStatus('ACTIVE');
                      }
                    }
                  }}
                  className="crm-saas-btn-secondary py-1.5 px-2 text-xs font-semibold border border-solid border-line-strong cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="mb-6">
              <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                Workspace Status:
              </label>
              <select
                value={inputValidityStatus}
                onChange={(e) => setInputValidityStatus(e.target.value)}
                className="crm-saas-input w-full py-2.5 px-3.5 text-sm font-semibold border border-solid border-line-strong"
              >
                <option value="ACTIVE">ACTIVE (Paid)</option>
                <option value="TRIAL">TRIAL (Free Trial)</option>
                <option value="EXPIRED">EXPIRED</option>
                <option value="SUSPENDED">SUSPENDED (Locked)</option>
                <option value="DRAFT">DRAFT</option>
              </select>
              {inputValidityDate > saasDateKey(new Date()) && (inputValidityStatus === 'EXPIRED' || inputValidityStatus === 'SUSPENDED') && (
                <div className="text-xs text-amber-700 dark:text-amber-300 mt-1.5 flex items-center gap-1.5">
                  <AlertTriangle size={14} className="shrink-0" />
                  <span>Saving {inputValidityStatus} will lock the entire workspace even with a future expiry date.</span>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditValidityTenant(null)}
                className="py-2.5 px-4 rounded-lg border border-solid border-line-strong bg-transparent hover:bg-raised text-ink cursor-pointer font-semibold text-[13.5px] transition-colors"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleSaveValidity}
                disabled={savingValidity}
                className="crm-saas-btn-primary py-2.5 px-5 font-bold text-[13.5px] border-0 cursor-pointer"
              >
                {savingValidity ? 'Saving...' : 'Save Expiry & Status'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Add New Business Module */}
      {showAddModuleModal && (
        <div className="crm-saas-modal-backdrop z-[100000]">
          <div className={`crm-saas-modal min-w-0 ${styles.compact} p-8 w-full max-w-[500px]`}>
            <div className="flex justify-between items-center mb-5 border-0 border-b border-solid border-line pb-3">
              <div>
                <h3 className="text-lg font-bold m-0 text-ink flex items-center gap-1.5">
                  <PlusCircle size={18} className="text-indigo-600 dark:text-indigo-400 shrink-0" /> + Add New Business Module
                </h3>
                <p className="m-0 mt-1 text-[13px] text-muted">
                  Will automatically appear in Onboarding, Pricing Calculator &amp; Client Subscriptions
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModuleModal(false)}
                className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            {addModuleError && (
              <div className="bg-red-500/15 border border-solid border-red-500/35 text-red-700 dark:text-red-300 py-2.5 px-3.5 rounded-lg mb-4 text-[13.5px] flex items-center gap-1.5">
                <AlertTriangle size={16} className="shrink-0" />
                <span>{addModuleError}</span>
              </div>
            )}

            <form onSubmit={handleAddNewModule} className="flex flex-col gap-4">
              <div>
                <label className="block text-[13px] font-semibold text-ink mb-1">
                  Module Unique Code * (Uppercase, e.g. INVENTORY_MANAGEMENT)
                </label>
                <input
                  type="text"
                  placeholder="e.g. INVENTORY_MANAGEMENT"
                  value={newModCode}
                  onChange={(e) => setNewModCode(e.target.value.toUpperCase().replace(/\s+/g, '_'))}
                  className="crm-saas-input w-full py-2.5 px-3.5 font-mono font-semibold text-sm border border-solid border-line-strong"
                  required
                />
              </div>

              <div>
                <label className="block text-[13px] font-semibold text-ink mb-1">
                  Module Display Name *
                </label>
                <input
                  type="text"
                  placeholder="e.g. Smart Inventory & Warehouse Tracking"
                  value={newModName}
                  onChange={(e) => setNewModName(e.target.value)}
                  className="crm-saas-input w-full py-2.5 px-3.5 text-sm border border-solid border-line-strong"
                  required
                />
              </div>

              <div className={`${styles.split} grid grid-cols-2 gap-3`}>
                <div>
                  <label className="block text-[13px] font-semibold text-ink mb-1">
                    Category
                  </label>
                  <select
                    value={newModCategory}
                    onChange={(e) => setNewModCategory(e.target.value)}
                    className="crm-saas-input w-full py-2.5 px-3.5 text-sm border border-solid border-line-strong"
                  >
                    <option value="OPERATIONS">OPERATIONS</option>
                    <option value="SALES">SALES</option>
                    <option value="TELEPHONY">TELEPHONY</option>
                    <option value="HR">HR</option>
                    <option value="FINANCE">FINANCE</option>
                    <option value="COMBO">COMBO</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[13px] font-semibold text-ink mb-1">
                    Monthly Rate (₹/User/Mo) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="99"
                    value={newModRate}
                    onChange={(e) => setNewModRate(e.target.value)}
                    className="crm-saas-input w-full py-2.5 px-3.5 text-sm font-bold border border-solid border-line-strong tabular-nums"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-[13px] font-semibold text-ink mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  placeholder="Short description of what features this module unlocks..."
                  value={newModDesc}
                  onChange={(e) => setNewModDesc(e.target.value)}
                  className="crm-saas-input w-full py-2.5 px-3.5 text-[13.5px] resize-y border border-solid border-line-strong"
                />
              </div>

              <div className="flex justify-end gap-3 mt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModuleModal(false)}
                  className="py-2.5 px-4 rounded-lg border border-solid border-line-strong bg-transparent hover:bg-raised text-ink cursor-pointer font-semibold text-[13.5px] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addingModule}
                  className="crm-saas-btn-primary py-2.5 px-5 font-bold text-[13.5px] border-0 cursor-pointer"
                >
                  {addingModule ? 'Saving...' : 'Add to Process Catalog 🚀'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Impersonate Workspace User Modal */}
      {impersonateTenant && (
        <div className="crm-saas-modal-backdrop z-[100000]">
          <div className={`crm-saas-modal min-w-0 ${styles.compact} p-7 w-full max-w-[720px] max-h-[90vh] flex flex-col border border-solid border-line`}>
            {/* Header */}
            <div className="flex justify-between items-start mb-5">
              <div className="flex items-center gap-3">
                <div className="w-[42px] h-[42px] rounded-[10px] bg-linear-to-br from-emerald-600 to-emerald-500 text-white flex items-center justify-center shadow-md shrink-0">
                  <LogIn size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-bold m-0 text-ink">
                    Login as Workspace User
                  </h3>
                  <p className="m-0 mt-1 text-[13px] text-muted">
                    Switch into <strong className="text-ink">{impersonateTenant.name}</strong> or any employee account in a tab-isolated view.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setImpersonateTenant(null)}
                className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1 transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            {/* Workspace Banner */}
            <div className="flex items-center justify-between flex-wrap gap-3 py-3 px-4 bg-raised rounded-[10px] border border-solid border-line mb-4 text-[13px]">
              <div>
                <span className="text-muted">Workspace: </span>
                <strong className="text-ink">{impersonateTenant.name}</strong>
                <span className="ml-1.5 font-mono text-xs py-0.5 px-1.5 bg-surface border border-solid border-line rounded text-ink tabular-nums">
                  {impersonateTenant.tenant_code}
                </span>
              </div>
              <div>
                <span className="text-muted">Admin: </span>
                <strong className="text-accent">{impersonateTenant.primary_contact_email || 'Not specified'}</strong>
              </div>
              <div>
                <span className="py-0.5 px-2 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold text-[11.5px] tabular-nums">
                  {impersonateUsers.length} Employee(s)
                </span>
              </div>
            </div>

            {/* Search Input */}
            <div className="relative mb-4">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
              <input
                type="text"
                placeholder="Search user by name, email, employee ID, or role..."
                value={impersonateSearch}
                onChange={e => setImpersonateSearch(e.target.value)}
                className="crm-saas-input w-full py-2 pr-3 pl-9 text-[13.5px] border border-solid border-line-strong"
              />
            </div>

            {/* Users List Container */}
            <div className="flex-1 overflow-y-auto max-h-[420px] border border-solid border-line rounded-[10px]">
              {loadingImpersonateUsers ? (
                <div className="p-10 text-center text-muted">
                  <RefreshCw size={24} className="animate-spin mx-auto mb-2 text-emerald-500" />
                  <p className="m-0 text-[13.5px]">Loading workspace users &amp; credentials...</p>
                </div>
              ) : (() => {
                const q = impersonateSearch.toLowerCase().trim();
                const filtered = impersonateUsers.filter(u => {
                  if (!q) return true;
                  const name = (u.emp_name || '').toLowerCase();
                  const email = (u.email || u.emp_official_mail_id || '').toLowerCase();
                  const empId = (u.emp_id || '').toLowerCase();
                  const role = (u.role || '').toLowerCase();
                  return name.includes(q) || email.includes(q) || empId.includes(q) || role.includes(q);
                });

                if (filtered.length === 0) {
                  return (
                    <div className="p-10 text-center text-muted">
                      <Users size={32} className="opacity-30 mx-auto mb-2" />
                      <p className="font-semibold m-0 mb-1 text-ink">
                        {impersonateUsers.length === 0 ? 'No registered users found in this workspace' : 'No matching users found'}
                      </p>
                      <p className="text-[13px] m-0">
                        {impersonateUsers.length === 0 
                          ? 'This client workspace may be newly created and the administrator has not completed their first login yet.'
                          : 'Try adjusting your search query.'}
                      </p>
                    </div>
                  );
                }

                return (
                  <SaasDataTable id="impersonation" label="Workspace users" key={impersonateSearch}><table className="w-full border-collapse text-left text-[13.5px]">
                    <thead className="bg-raised sticky top-0 z-[1]">
                      <tr className="border-0 border-b border-solid border-line">
                        <th className="py-2.5 px-3.5 font-semibold text-muted">Employee / User</th>
                        <th className="py-2.5 px-3.5 font-semibold text-muted">Role</th>
                        <th className="py-2.5 px-3.5 font-semibold text-muted">Status</th>
                        <th className="py-2.5 px-3.5 font-semibold text-muted text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map(user => {
                        const email = user.email || user.emp_official_mail_id || 'No email';
                        const isPrimaryAdmin = impersonateTenant.primary_contact_email && 
                          email.toLowerCase() === impersonateTenant.primary_contact_email.toLowerCase();
                        const isLaunching = launchingUserId === user.user_id;

                        return (
                          <tr key={user.user_id} className={`border-0 border-b border-solid border-line ${isPrimaryAdmin ? 'bg-emerald-500/8' : 'bg-transparent'}`}>
                            <td className="py-3 px-3.5">
                              <div className="flex items-center gap-2.5">
                                <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-[13px] shrink-0 ${
                                  isPrimaryAdmin
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                                }`}>
                                  {(user.emp_name || email || 'U').charAt(0).toUpperCase()}
                                </div>
                                <div>
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <strong className="text-ink">{user.emp_name || 'Unnamed Employee'}</strong>
                                    {isPrimaryAdmin && (
                                      <span className="text-[11px] py-0.5 px-1.5 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 rounded font-bold">
                                        👑 Workspace Admin
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-muted mt-0.5 tabular-nums">
                                    {email} {user.emp_id ? `• ID: ${user.emp_id}` : ''}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-3.5">
                              <span className={`py-0.5 px-2 rounded-md text-xs font-semibold ${
                                user.role === 'admin' || user.role === 'Admin'
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                  : 'bg-slate-500/15 text-slate-700 dark:text-slate-300'
                              }`}>
                                {user.role || 'agent'}
                              </span>
                            </td>
                            <td className="py-3 px-3.5">
                              <span className={`py-0.5 px-2 rounded-xl text-[11.5px] font-bold ${
                                user.is_approved !== false
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-red-500/15 text-red-700 dark:text-red-300'
                              }`}>
                                {user.is_approved !== false ? 'Active' : 'On Hold'}
                              </span>
                            </td>
                            <td className="py-3 px-3.5 text-right">
                              <button
                                type="button"
                                onClick={() => handleLaunchImpersonation(user)}
                                disabled={isLaunching}
                                className={`py-1.5 px-3.5 rounded-md border-0 text-white text-xs font-semibold inline-flex items-center gap-1 shadow-xs transition-colors ${
                                  isPrimaryAdmin ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-blue-600 hover:bg-blue-700'
                                } ${isLaunching ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
                                title="Open this user's personalized workspace in a new tab"
                              >
                                {isLaunching ? <RefreshCw size={12} className="animate-spin" /> : <ExternalLink size={12} />}
                                <span>{isLaunching ? 'Opening...' : 'Login in New Tab'}</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table></SaasDataTable>
                );
              })()}
            </div>

            {/* Footer */}
            <div className="flex justify-between items-center mt-5 pt-3 border-0 border-t border-solid border-line gap-3 flex-wrap">
              <div className="text-xs text-muted flex items-center gap-1.5">
                <ShieldCheck size={14} className="text-emerald-500 shrink-0" />
                <span>Zero Cookie Mutation • Tab-isolated session keeps your Master Admin tab 100% active.</span>
              </div>
              <button
                type="button"
                onClick={() => setImpersonateTenant(null)}
                className="py-2 px-5 rounded-md border border-solid border-line-strong bg-transparent hover:bg-raised cursor-pointer text-[13.5px] font-semibold text-muted hover:text-ink transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Seller & Receiving Bank Profile Modal (Master Admin) */}
      {showSellerModal && (
        <div
          onClick={() => setShowSellerModal(false)}
          className="crm-saas-modal-backdrop z-[10050]"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="crm-saas-modal min-w-0 w-full max-w-[620px] max-h-[90vh] overflow-y-auto p-6 text-ink"
          >
            <div className="flex justify-between items-center border-0 border-b border-solid border-line pb-3 mb-4">
              <div>
                <h3 className="m-0 text-[17px] font-extrabold text-ink flex items-center gap-2">
                  <CreditCard size={18} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
                  Master Seller &amp; Receiving Bank Profile
                </h3>
                <p className="m-0 mt-1 text-xs text-muted">
                  Appears as Issuer &amp; Payment Bank/UPI details on all Proforma, Tax Invoices, PDF prints &amp; WhatsApp bills.
                </p>
              </div>
              <button type="button" onClick={() => setShowSellerModal(false)} className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink transition-colors">
                <X size={20} />
              </button>
            </div>

            {sellerError && (
              <div className="mb-3.5 py-2.5 px-3.5 rounded-lg bg-red-500/15 border border-solid border-red-500/35 text-red-700 dark:text-red-300 text-[13px] font-semibold">
                {sellerError}
              </div>
            )}

            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))] gap-3.5">
              <div>
                <label className="block text-xs font-bold text-ink mb-1">Seller Company Name *</label>
                <input
                  type="text"
                  value={sellerDraft.company_name}
                  onChange={e => setSellerDraft(prev => ({ ...prev, company_name: e.target.value }))}
                  placeholder="SUPUJA CREATIONS"
                  className="crm-saas-input w-full py-2 px-2.5 text-[13.5px] border border-solid border-line-strong"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-ink mb-1">Tagline / Division</label>
                <input
                  type="text"
                  value={sellerDraft.tagline}
                  onChange={e => setSellerDraft(prev => ({ ...prev, tagline: e.target.value }))}
                  placeholder="SPC Workspace • Enterprise SaaS & Cloud Solutions"
                  className="crm-saas-input w-full py-2 px-2.5 text-[13.5px] border border-solid border-line-strong"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-ink mb-1">GSTIN</label>
                <input
                  type="text"
                  value={sellerDraft.gstin}
                  onChange={e => setSellerDraft(prev => ({ ...prev, gstin: e.target.value }))}
                  placeholder="e.g. 07ABCDE1234F1Z5"
                  className="crm-saas-input w-full py-2 px-2.5 text-[13.5px] uppercase border border-solid border-line-strong tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-ink mb-1">CIN / PAN</label>
                <input
                  type="text"
                  value={sellerDraft.cin_pan}
                  onChange={e => setSellerDraft(prev => ({ ...prev, cin_pan: e.target.value }))}
                  placeholder="Optional CIN or PAN"
                  className="crm-saas-input w-full py-2 px-2.5 text-[13.5px] uppercase border border-solid border-line-strong tabular-nums"
                />
              </div>
              <div className="col-span-full">
                <label className="block text-xs font-bold text-ink mb-1">Registered Address</label>
                <input
                  type="text"
                  value={sellerDraft.address}
                  onChange={e => setSellerDraft(prev => ({ ...prev, address: e.target.value }))}
                  placeholder="Full office address for GST & commercial bills"
                  className="crm-saas-input w-full py-2 px-2.5 text-[13.5px] border border-solid border-line-strong"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-ink mb-1">Support / Billing Email</label>
                <input
                  type="email"
                  value={sellerDraft.support_email}
                  onChange={e => setSellerDraft(prev => ({ ...prev, support_email: e.target.value }))}
                  placeholder="billing@supujacreations.com"
                  className="crm-saas-input w-full py-2 px-2.5 text-[13.5px] border border-solid border-line-strong"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-ink mb-1">Support / Billing Phone</label>
                <input
                  type="text"
                  value={sellerDraft.support_phone}
                  onChange={e => setSellerDraft(prev => ({ ...prev, support_phone: e.target.value }))}
                  placeholder="+91-XXXXXXXXXX"
                  className="crm-saas-input w-full py-2 px-2.5 text-[13.5px] border border-solid border-line-strong tabular-nums"
                />
              </div>
            </div>

            <div className="mt-4 pt-3.5 border-0 border-t border-dashed border-line-strong">
              <div className="text-xs font-extrabold text-ink mb-2.5">
                Receiving Bank &amp; UPI Details (Where Client Workspaces Pay)
              </div>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))] gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-ink mb-1">Bank Account Holder Name</label>
                  <input
                    type="text"
                    value={sellerDraft.account_name}
                    onChange={e => setSellerDraft(prev => ({ ...prev, account_name: e.target.value }))}
                    placeholder="SuPuja Creations"
                    className="crm-saas-input w-full py-2 px-2.5 text-[13.5px] border border-solid border-line-strong"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-ink mb-1">Bank Name &amp; Branch</label>
                  <input
                    type="text"
                    value={sellerDraft.bank_name}
                    onChange={e => setSellerDraft(prev => ({ ...prev, bank_name: e.target.value }))}
                    placeholder="e.g. HDFC Bank Ltd / SBI"
                    className="crm-saas-input w-full py-2 px-2.5 text-[13.5px] border border-solid border-line-strong"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-ink mb-1">Account Number</label>
                  <input
                    type="text"
                    value={sellerDraft.account_number}
                    onChange={e => setSellerDraft(prev => ({ ...prev, account_number: e.target.value }))}
                    placeholder="Enter receiving bank account no."
                    className="crm-saas-input w-full py-2 px-2.5 text-[13.5px] font-mono border border-solid border-line-strong tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-ink mb-1">IFSC Code</label>
                  <input
                    type="text"
                    value={sellerDraft.ifsc_code}
                    onChange={e => setSellerDraft(prev => ({ ...prev, ifsc_code: e.target.value }))}
                    placeholder="e.g. HDFC000XXXX"
                    className="crm-saas-input w-full py-2 px-2.5 text-[13.5px] font-mono uppercase border border-solid border-line-strong tabular-nums"
                  />
                </div>
                <div className="col-span-full">
                  <label className="block text-xs font-bold text-ink mb-1">UPI ID / VPA</label>
                  <input
                    type="text"
                    value={sellerDraft.upi_vpa}
                    onChange={e => setSellerDraft(prev => ({ ...prev, upi_vpa: e.target.value }))}
                    placeholder="e.g. supujacreations@hdfcbank"
                    className="crm-saas-input w-full py-2 px-2.5 text-[13.5px] font-mono border border-solid border-line-strong"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-5 pt-3.5 border-0 border-t border-solid border-line">
              <button
                type="button"
                onClick={() => setShowSellerModal(false)}
                className="crm-saas-btn-secondary py-2 px-4 text-ink text-[13.5px] font-semibold border border-solid border-line-strong cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingSeller}
                onClick={async () => {
                  setSavingSeller(true);
                  setSellerError(null);
                  try {
                    const res = await updateSaasSellerProfile(sellerDraft);
                    if (!res?.success) throw new Error(res?.error || 'Could not save seller & bank details.');
                    setSellerProfile(res.sellerProfile);
                    setShowSellerModal(false);
                    showNotification('Master Seller & Bank Details saved cleanly!', false);
                    window.dispatchEvent(new CustomEvent('saas-billing-updated'));
                  } catch (err) {
                    setSellerError(err.message || 'Save failed.');
                  } finally {
                    setSavingSeller(false);
                  }
                }}
                className={`crm-saas-btn-primary inline-flex items-center gap-1.5 py-2 px-4 text-[13.5px] font-bold border-0 ${
                  savingSeller ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
                }`}
              >
                <Save size={15} />
                {savingSeller ? 'Saving...' : 'Save Seller & Bank Details'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Review & Approve New Tenant Trial Signup Modal */}
      {reviewingSignup && (
        <div
          onClick={() => setReviewingSignup(null)}
          className="crm-saas-modal-backdrop z-[1000005]"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="crm-saas-modal min-w-0 text-ink w-full max-w-[580px] max-h-[90vh] overflow-y-auto p-5"
          >
            <div className="flex justify-between items-start border-0 border-b border-solid border-line pb-3 mb-3.5">
              <div>
                <div className="text-[11.5px] font-extrabold text-emerald-600 dark:text-emerald-400 uppercase">{reviewingSignup.commercial?.intent==='buy'?'Paid order approval':'Manual trial approval'}</div>
                <h3 className="m-0 mt-0.5 text-lg font-extrabold text-ink">{reviewingSignup.company_name}</h3>
                <div className="text-xs text-muted tabular-nums">
                  {reviewingSignup.admin_name} • {reviewingSignup.admin_email} • {reviewingSignup.admin_mobile}
                </div>
                {reviewingSignup.gstin && <div className="text-xs text-indigo-700 dark:text-indigo-300 tabular-nums">GSTIN: {reviewingSignup.gstin}</div>}
              </div>
              <button type="button" onClick={() => setReviewingSignup(null)} className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink transition-colors">
                <X size={20} />
              </button>
            </div>

            {reviewingSignup.commercial?.intent==='buy' ? <p>Billing draft · {reviewingSignup.commercial.selection.planId} · {reviewingSignup.requested_seats} seats · {reviewingSignup.commercial.selection.branches} branches · {reviewingSignup.commercial.selection.months} months. Access begins after verified payment.</p> : <>
            <div className={`${styles.split} grid grid-cols-2 gap-3 mb-3.5`}>
              <div>
                <label className="block text-xs font-bold text-ink mb-1">Trial Days (Default 3)</label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={approveDraft.trialDays}
                  onChange={e => setApproveDraft(p => ({ ...p, trialDays: Math.max(1, Number(e.target.value) || 3) }))}
                  className="crm-saas-input w-full py-2 px-2.5 text-sm border border-solid border-line-strong tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-ink mb-1">Trial Seats (Default 3)</label>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={approveDraft.userSeats}
                  onChange={e => setApproveDraft(p => ({ ...p, userSeats: Math.max(1, Number(e.target.value) || 3) }))}
                  className="crm-saas-input w-full py-2 px-2.5 text-sm border border-solid border-line-strong tabular-nums"
                />
              </div>
            </div>

            <div className="mb-3.5">
              <div className="text-xs font-bold text-ink mb-1.5 tabular-nums">Approved Modules ({approveDraft.modules.length})</div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,195px),1fr))] gap-1.5 max-h-[220px] overflow-y-auto p-2 border border-solid border-line rounded-lg bg-raised">
                {catalog.filter(c => c.is_active !== false && !SAAS_INTERNAL_KEYS.has(c.process_code)).map(mod => {
                  const checked = approveDraft.modules.includes(mod.process_code);
                  return (
                    <label key={mod.process_code} className={`flex items-center gap-1.5 text-xs cursor-pointer py-1 px-1.5 rounded transition-colors ${checked ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300 font-semibold' : 'bg-transparent text-ink hover:bg-surface'}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => setApproveDraft(p => ({
                          ...p,
                          modules: checked
                            ? p.modules.filter(m => m !== mod.process_code)
                            : [...p.modules, mod.process_code],
                        }))}
                        className="border border-solid border-line-strong"
                      />
                      <span>{mod.display_name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
            </>}
            <div className="mb-3.5">
              <label className="block text-xs font-bold text-muted mb-1">Rejection Reason (if rejecting)</label>
              <input
                type="text"
                value={rejectDraftReason}
                onChange={e => setRejectDraftReason(e.target.value)}
                placeholder="Optional reason for rejection"
                className="crm-saas-input w-full py-1.5 px-2.5 text-[13px] border border-solid border-line-strong"
              />
            </div>

            <div className="flex justify-between items-center gap-2.5 flex-wrap">
              <button
                type="button"
                disabled={Boolean(signupBusyId)}
                onClick={() => handleRejectSignup(reviewingSignup.id)}
                className="py-2 px-3.5 rounded-lg border border-solid border-red-500/35 bg-red-500/12 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-[13px] font-bold cursor-pointer transition-colors"
              >
                Reject Request
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setReviewingSignup(null)}
                  className="crm-saas-btn-secondary py-2 px-3.5 text-ink text-[13px] font-semibold border border-solid border-line-strong cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={Boolean(signupBusyId) || approveDraft.modules.length === 0}
                  onClick={handleApproveSignup}
                  className="py-2 px-4 rounded-lg border-0 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-[13px] font-extrabold cursor-pointer tabular-nums transition-colors"
                >
                  {signupBusyId === reviewingSignup.id
                    ? 'Approving...'
                    : reviewingSignup.commercial?.intent==='buy' ? 'Approve for payment' : 'Approve trial · '+approveDraft.trialDays+' days'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
