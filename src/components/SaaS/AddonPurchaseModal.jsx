'use client';

import React, { useState, useEffect, useRef } from 'react';
import WorkspaceDataTable from '@/components/common/WorkspaceDataTable';
import {
  X,
  UserPlus,
  Layers,
  CheckCircle2,
  AlertCircle,
  Plus,
  Minus,
  Sparkles,
  ShieldCheck,
  Zap,
  PhoneCall,
  FileSpreadsheet,
  CheckSquare,
  ListTodo,
  Clock,
  UserCheck,
  Building2,
  RefreshCw
} from 'lucide-react';
import {
  getProcessCatalog,
  purchaseAddonSeats,
  purchaseAddonModule,
  getOwnTenantBillingSummary
} from '@/app/actions/saasSubscription';
import { saasInvoiceTotals } from '@/lib/saasBilling';
import CashfreeCheckoutButton from '@/components/SaaS/CashfreeCheckoutButton';

const PROCESS_ICONS = {
  LEADS_ONLY: FileSpreadsheet,
  CALLING_STANDALONE: PhoneCall,
  LEADS_WITH_CALLING: Zap,
  TASK_DELEGATION: ListTodo,
  SMART_CHECKLIST: CheckSquare,
  ATTENDANCE: Clock,
  RECRUITER: UserCheck,
  PARTY_MASTER: Building2
};

export default function AddonPurchaseModal({
  tenantId = null,
  subscription = null,
  entitlements = null,
  isOpen = false,
  onClose = null
}) {
  const [modalOpen, setModalOpen] = useState(isOpen);
  const inFlight = useRef(false);
  const requests = useRef(new Map());
  const requestFor = details => {
    const key=JSON.stringify([tenantId,subscription?.user_seat_limit,details]);
    if(!requests.current.has(key)) {
      let request;
      try {request=sessionStorage.getItem('saas-addon:'+key);} catch { /* Storage is optional. */ }
      request=request||crypto.randomUUID();requests.current.set(key,request);
      try {sessionStorage.setItem('saas-addon:'+key,request);} catch { /* Keep the in-memory request. */ }
    }
    return requests.current.get(key);
  };
  const [activeTab, setActiveTab] = useState('SEATS'); // 'SEATS' | 'MODULES'

  const [catalog, setCatalog] = useState([]);
  const [enabledModuleDetails, setEnabledModuleDetails] = useState([]);
  const [seatAdditionsMap, setSeatAdditionsMap] = useState({});
  const [expansionMode, setExpansionMode] = useState('MODULES'); // 'MODULES' (table) | 'WORKSPACE'
  const [additionalSeats, setAdditionalSeats] = useState(1);
  const [loading, setLoading] = useState(false);
  const [requestingModule, setRequestingModule] = useState(null);
  const [configuringModule, setConfiguringModule] = useState(null);
  const [moduleUsers, setModuleUsers] = useState(1);
  const [requestedModules, setRequestedModules] = useState({});
  const [pendingModuleInvoices, setPendingModuleInvoices] = useState({});
  const [lastCreatedProforma, setLastCreatedProforma] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);

  // Listen for custom event 'open-addon-modal'
  useEffect(() => {
    const handleOpen = () => {
      setModalOpen(true);
      setSuccessMsg(null);
      setErrorMsg(null);
    };
    window.addEventListener('open-addon-modal', handleOpen);
    return () => {
      window.removeEventListener('open-addon-modal', handleOpen);
    };
  }, []);

  const isModalActive = modalOpen || isOpen;

  useEffect(() => {
    let isMounted = true;
    async function loadCatalog() {
      try {
        const [res, billingRes] = await Promise.all([
          getProcessCatalog(tenantId),
          tenantId ? getOwnTenantBillingSummary(tenantId).catch(() => null) : Promise.resolve(null)
        ]);
        if (isMounted && res.success) {
          setCatalog(res.catalog.filter(p => p.is_active !== false));
        }
        if (isMounted && billingRes?.success) {
          if (Array.isArray(billingRes.subscription?.enabled_modules)) {
            setEnabledModuleDetails(billingRes.subscription.enabled_modules);
          }
          if (Array.isArray(billingRes.invoices)) {
            const pendingMap = {};
            const pendingInvMap = {};
            for (const inv of billingRes.invoices) {
              if (String(inv.status || '').toUpperCase() === 'PENDING' && inv.category === 'ADDON_MODULE' && !inv.seat_expansion) {
                const desc = String(inv.description || '');
                const code = inv.module_key || desc.replace('Module add-on request:', '').trim();
                if (code && !pendingMap[code]) {
                  pendingMap[code] = inv.requested_users
                    ? `${inv.invoice_number || 'Pending'} • ${inv.requested_users} Users`
                    : (inv.invoice_number || 'Requested');
                  const totals = saasInvoiceTotals(inv.amount, inv.gst_type || 'IGST', inv);
                  pendingInvMap[code] = {
                    invoiceNumber: inv.invoice_number,
                    totalPayable: Number(totals.total_payable || 0),
                  };
                }
              }
            }
            setRequestedModules(pendingMap);
            setPendingModuleInvoices(pendingInvMap);
          }
        }
      } catch (err) {
        console.error('Addon modal catalog fetch error:', err);
      }
    }
    if (isModalActive) {
      loadCatalog();
    }
    return () => {
      isMounted = false;
    };
  }, [isModalActive, tenantId]);

  // Merge active modules from BOTH entitlements prop AND live getOwnTenantBillingSummary enabled_modules
  const propActiveKeys = entitlements ? Object.keys(entitlements).filter((k) => entitlements[k]) : [];
  const summaryActiveKeys = (enabledModuleDetails || []).map(d => d.process_code).filter(Boolean);
  const activeModuleKeysList = Array.from(new Set([...summaryActiveKeys, ...propActiveKeys]));
  const hasComboLeadCalling = activeModuleKeysList.includes('LEADS_WITH_CALLING');
  const detailsByCode = new Map(enabledModuleDetails.map(d => [d.process_code, d]));

  const currentSeatLimit = subscription?.user_seat_limit || 5;
  const daysRemaining = subscription?.is_expired
    ? 0
    : (subscription?.days_remaining === 0 ? 1 : Math.max(0, Number(subscription?.days_remaining) || 0));

  const baseModulesSource = catalog.length > 0 ? catalog : enabledModuleDetails;
  const activeBillableModules = baseModulesSource
    .filter(p =>
      activeModuleKeysList.includes(p.process_code) &&
      !(hasComboLeadCalling && (p.process_code === 'LEADS_ONLY' || p.process_code === 'CALLING_STANDALONE'))
    )
    .map(p => {
      const det = detailsByCode.get(p.process_code);
      const licensed = Number(det?.licensed_seats) > 0 ? Number(det.licensed_seats) : currentSeatLimit;
      return {
        ...p,
        licensed_seats: licensed,
        monthly_rate_per_user: Number(det?.monthly_rate_per_user ?? p.monthly_rate_per_user ?? 0),
        has_custom_seats: licensed < currentSeatLimit || Boolean(det?.has_custom_seats)
      };
    });

  if (!isModalActive) return null;

  // Workspace-wide calculation (optional mode)
  const workspaceWideModules = activeBillableModules.filter(m => m.licensed_seats >= currentSeatLimit);
  const workspaceRatePerUser = (workspaceWideModules.length > 0 ? workspaceWideModules : activeBillableModules)
    .reduce((sum, p) => sum + Number(p.monthly_rate_per_user || 0), 0);
  const proratedMultiplier = Math.max(0, daysRemaining / 30);

  // Selected module rows with add > 0 in Table mode
  const selectedExpansionRows = activeBillableModules
    .map(mod => {
      const addCount = Math.max(0, parseInt(seatAdditionsMap[mod.process_code] || 0, 10) || 0);
      const rowCost = Math.round(addCount * mod.monthly_rate_per_user * proratedMultiplier * 100) / 100;
      return {
        ...mod,
        addCount,
        newSeats: mod.licensed_seats + addCount,
        rowCost
      };
    })
    .filter(r => r.addCount > 0);

  const totalModuleAddSeats = selectedExpansionRows.reduce((s, r) => s + r.addCount, 0);
  const totalModuleAddonCost = Math.round(selectedExpansionRows.reduce((s, r) => s + r.rowCost, 0) * 100) / 100;
  const workspaceAddonCost = Math.round(additionalSeats * workspaceRatePerUser * proratedMultiplier * 100) / 100;
  const estimatedSeatAddonCost = expansionMode === 'WORKSPACE' ? workspaceAddonCost : totalModuleAddonCost;

  const setModuleAddCount = (code, val) => {
    const clean = Math.max(0, Math.min(10000, parseInt(val, 10) || 0));
    setSeatAdditionsMap(prev => ({ ...prev, [code]: clean }));
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const applyBulkSeats = (num) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    if (num <= 0) {
      setSeatAdditionsMap({});
      return;
    }
    const currentlyChecked = activeBillableModules.filter(m => (parseInt(seatAdditionsMap[m.process_code] || 0, 10) || 0) > 0);
    const targets = currentlyChecked.length > 0 ? currentlyChecked : activeBillableModules;
    const next = { ...seatAdditionsMap };
    targets.forEach(m => {
      next[m.process_code] = num;
    });
    setSeatAdditionsMap(next);
  };

  const handleClose = () => {
    setModalOpen(false);
    onClose?.();
  };

  const handleAddSeats = async () => {
    if (!tenantId) {
      setErrorMsg('Tenant ID missing. Please refresh.');
      return;
    }
    if (expansionMode === 'MODULES' && selectedExpansionRows.length === 0) {
      setErrorMsg('Please select at least 1 module and enter additional seats.');
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      let res;
      if (expansionMode === 'WORKSPACE') {
        res = await purchaseAddonSeats(
          tenantId,
          additionalSeats,
          requestFor(['seats', 'ALL_WORKSPACE', additionalSeats, subscription?.valid_until]),
          'ALL_WORKSPACE'
        );
      } else {
        const additions = selectedExpansionRows.map(r => ({
          module_key: r.process_code,
          additional_seats: r.addCount
        }));
        const sig = additions.map(a => `${a.module_key}:${a.additional_seats}`).sort().join(',');
        res = await purchaseAddonSeats(
          tenantId,
          totalModuleAddSeats,
          requestFor(['seats-batch', sig, subscription?.valid_until]),
          additions.length === 1 ? additions[0].module_key : null,
          additions
        );
      }
      if (res.success) {
        const invNo = res?.invoice?.invoice_number;
        if (invNo && res?.invoice) {
          const totals = saasInvoiceTotals(res.invoice.amount, res.invoice.gst_type || 'IGST', res.invoice);
          setLastCreatedProforma({
            invoiceNumber: invNo,
            totalPayable: Number(totals.total_payable || 0),
            kind: 'SEATS',
          });
        }
        setSuccessMsg(invNo ? `${res.message} (Proforma: ${invNo})` : res.message);
        if (expansionMode === 'MODULES') setSeatAdditionsMap({});
        window.dispatchEvent(new CustomEvent('saas-billing-updated'));
      } else {
        setErrorMsg(res.error || 'Failed to add seats.');
      }
    } catch (err) {
      setErrorMsg(err.message || 'An unexpected error occurred.');
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  };

  const handleUnlockModule = async (procCode, selectedUsersCount = currentSeatLimit) => {
    if (!tenantId) {
      setErrorMsg('Tenant ID missing. Please refresh.');
      return;
    }
    const cleanUsers = Math.max(1, Math.min(currentSeatLimit, parseInt(selectedUsersCount, 10) || 1));
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    setRequestingModule(procCode);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await purchaseAddonModule(
        tenantId,
        procCode,
        requestFor(['module', procCode, cleanUsers, subscription?.valid_until]),
        cleanUsers
      );
      if (res.success) {
        const invNo = res?.invoice?.invoice_number || 'Pending';
        const totals = res?.invoice ? saasInvoiceTotals(res.invoice.amount, res.invoice.gst_type || 'IGST', res.invoice) : null;
        if (res?.invoice?.invoice_number) {
          setLastCreatedProforma({
            invoiceNumber: res.invoice.invoice_number,
            totalPayable: Number(totals?.total_payable || 0),
            kind: 'MODULE',
          });
          setPendingModuleInvoices(prev => ({
            ...prev,
            [procCode]: {
              invoiceNumber: res.invoice.invoice_number,
              totalPayable: Number(totals?.total_payable || 0),
            },
          }));
        }
        setRequestedModules(prev => ({ ...prev, [procCode]: `${invNo} • ${cleanUsers} Users` }));
        setConfiguringModule(null);
        setSuccessMsg(res?.invoice?.invoice_number ? `${res.message} (Proforma: ${res.invoice.invoice_number})` : res.message);
        window.dispatchEvent(new CustomEvent('saas-billing-updated'));
      } else {
        setErrorMsg(res.error || 'Failed to unlock module.');
      }
    } catch (err) {
      setErrorMsg(err.message || 'An unexpected error occurred.');
    } finally {
      inFlight.current = false;
      setLoading(false);
      setRequestingModule(null);
    }
  };

  return (
    <div
      className="crm-saas-modal-backdrop z-[9999]"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="crm-saas-modal w-full max-w-[860px] max-h-[90vh] overflow-hidden flex flex-col">
        {/* MODAL HEADER */}
        <div className="px-6 py-4 border-0 border-b border-solid border-line flex items-center justify-between gap-3 bg-raised">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0">
              <Sparkles size={20} />
            </div>
            <div className="min-w-0">
              <h3 className="m-0 text-lg font-bold text-ink">
                Add-on Seats &amp; Module Manager (SaaS Add-ons)
              </h3>
              <p className="m-0 text-xs text-muted tabular-nums">
                Current Active Seats: <strong className="text-ink">{currentSeatLimit} Users</strong> | Remaining Term: <strong className="text-ink">{daysRemaining} Days</strong>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="bg-transparent border-0 text-muted hover:text-ink hover:bg-surface cursor-pointer p-1.5 rounded-lg flex items-center justify-center shrink-0 transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* FEEDBACK MESSAGES */}
        {errorMsg && (
          <div className="mx-6 mt-4 px-4 py-3 bg-red-500/12 border border-solid border-red-500/25 rounded-lg text-red-700 dark:text-red-300 text-[13.5px] flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="mx-6 mt-4 px-4 py-3 bg-emerald-500/12 border border-solid border-emerald-500/25 rounded-lg text-emerald-700 dark:text-emerald-300 text-[13.5px] flex items-center justify-between flex-wrap gap-2.5">
            <div className="flex items-center gap-2 flex-[1_1_260px]">
              <CheckCircle2 size={16} className="shrink-0" />
              <span>{successMsg}</span>
            </div>
            {lastCreatedProforma?.invoiceNumber && lastCreatedProforma.totalPayable >= 1 && (
              <CashfreeCheckoutButton
                tenantId={tenantId}
                invoiceNumber={lastCreatedProforma.invoiceNumber}
                amount={lastCreatedProforma.totalPayable}
                label={`Pay ₹${lastCreatedProforma.totalPayable.toLocaleString('en-IN')} Now`}
                size="sm"
                variant="emerald"
                reloadOnSuccess={true}
              />
            )}
          </div>
        )}

        {/* TAB TOGGLE */}
        <div className="flex gap-2 px-6 pt-3 border-0 border-b border-solid border-line">
          <button
            type="button"
            onClick={() => setActiveTab('SEATS')}
            className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-bold border-0 border-b-[3px] border-solid bg-transparent cursor-pointer transition-colors ${
              activeTab === 'SEATS'
                ? 'border-accent text-accent'
                : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            <UserPlus size={16} /> Add Extra Seats
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('MODULES')}
            className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-bold border-0 border-b-[3px] border-solid bg-transparent cursor-pointer transition-colors ${
              activeTab === 'MODULES'
                ? 'border-accent text-accent'
                : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            <Layers size={16} /> Unlock Additional Modules
          </button>
        </div>

        {/* MODAL BODY */}
        <div className="px-3 sm:px-6 py-5 flex-1 overflow-y-auto min-h-0">
          {activeTab === 'SEATS' && (
            <div>
              {/* EXPANSION MODE PILLS */}
              <div className="flex items-center justify-between flex-wrap gap-2.5 mb-3.5">
                <div className="crm-saas-pill-track max-w-full flex-wrap">
                  <button
                    type="button"
                    onClick={() => { setExpansionMode('MODULES'); setErrorMsg(null); setSuccessMsg(null); }}
                    className={`px-3 py-1.5 text-xs font-bold rounded-lg border-0 cursor-pointer tabular-nums transition-colors ${
                      expansionMode === 'MODULES'
                        ? 'bg-accent text-white shadow-xs'
                        : 'bg-transparent text-muted hover:text-ink'
                    }`}
                  >
                    Module-Wise Table ({activeBillableModules.length} Modules)
                  </button>
                  <button
                    type="button"
                    onClick={() => { setExpansionMode('WORKSPACE'); setErrorMsg(null); setSuccessMsg(null); }}
                    className={`px-3 py-1.5 text-xs font-bold rounded-lg border-0 cursor-pointer transition-colors ${
                      expansionMode === 'WORKSPACE'
                        ? 'bg-accent text-white shadow-xs'
                        : 'bg-transparent text-muted hover:text-ink'
                    }`}
                  >
                    All Workspace Capacity
                  </button>
                </div>

                {expansionMode === 'MODULES' && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11.5px] font-semibold text-muted">Quick Fill:</span>
                    {[1, 2, 5, 6, 10].map(num => (
                      <button
                        key={num}
                        type="button"
                        onClick={() => applyBulkSeats(num)}
                        className="px-2 py-0.5 text-[11.5px] font-bold rounded-md border border-solid border-indigo-500/30 bg-indigo-500/12 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 cursor-pointer tabular-nums transition-colors"
                        title="Apply this seat increase to checked modules (or all modules if none checked)"
                      >
                        +{num}
                      </button>
                    ))}
                    {selectedExpansionRows.length > 0 && (
                      <button
                        type="button"
                        onClick={() => applyBulkSeats(0)}
                        className="px-2 py-0.5 text-[11.5px] font-semibold rounded-md border border-solid border-red-500/30 bg-red-500/12 hover:bg-red-500/20 text-red-700 dark:text-red-300 cursor-pointer transition-colors"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                )}
              </div>

              {expansionMode === 'MODULES' ? (
                <>
                  <div data-addon-seats="" className="min-w-0 border border-solid border-line rounded-xl overflow-hidden mb-4">
                    <style>{`
                      [data-addon-seats] { container-type: inline-size; }
                      @container (max-width: 725px) {
                        [data-addon-seats] table, [data-addon-seats] tbody {
                          display: block; width: 100%; min-width: 0 !important;
                        }
                        [data-addon-seats] thead { display: none; }
                        [data-addon-seats] tbody tr {
                          position: relative; display: grid; align-items: center;
                          grid-template-columns: repeat(2, minmax(0, 1fr));
                        }
                        [data-addon-seats] td:first-child:not([colspan]) { position: absolute; top: 0; left: 0; }
                        [data-addon-seats] input[type="checkbox"] { width: 20px; height: 20px; }
                        [data-addon-seats] td:nth-child(2) {
                          grid-column: 1 / -1; padding-left: 42px !important; min-height: 38px;
                        }
                        [data-addon-seats] td[colspan], [data-addon-seats] td:nth-child(5) { grid-column: 1 / -1; }
                        [data-addon-seats] td[data-label] { text-align: center; }
                        [data-addon-seats] td[data-label]::before {
                          display: block; content: attr(data-label); margin-bottom: 3px;
                          color: var(--text-secondary); font-size: 12px; font-weight: 500;
                        }
                        [data-addon-seats] button, [data-addon-seats] input[type="number"] {
                          min-width: 40px; min-height: 40px;
                        }
                      }
                    `}</style>
                    <WorkspaceDataTable compact id="saas-addon-seats" label="Module seat adjustments" columns={[
                      ['select', '✓', 44, 42, 'center'],
                      ['module', 'Active Module', 150, 110],
                      ['current', 'Current', 80, 70, 'center'],
                      ['rate', 'Rate/u/mo', 96, 76, 'right'],
                      ['add', 'Add Seats', 155, 142, 'center'],
                      ['total', 'New Total', 90, 70, 'center'],
                      ['cost', `Cost (${daysRemaining}d)`, 110, 84, 'right'],
                    ]}>
                      <tbody>
                        {activeBillableModules.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="p-6 text-center text-muted">
                              No active billable modules found. Loading or check workspace entitlements.
                            </td>
                          </tr>
                        ) : (
                          activeBillableModules.map((mod) => {
                            const addVal = Math.max(0, parseInt(seatAdditionsMap[mod.process_code] || 0, 10) || 0);
                            const isSelected = addVal > 0;
                            const rowCost = Math.round(addVal * mod.monthly_rate_per_user * proratedMultiplier * 100) / 100;
                            const IconComp = PROCESS_ICONS[mod.process_code] || Zap;
                            return (
                              <tr
                                key={mod.process_code}
                                className={`border-0 border-b border-solid border-line transition-colors ${
                                  isSelected ? 'bg-indigo-500/10' : 'bg-surface hover:bg-raised'
                                }`}
                              >
                                <td className="px-2.5 py-2 text-center">
                                  <input
                                    type="checkbox"
                                    aria-label={`Select ${mod.display_name}`}
                                    checked={isSelected}
                                    onChange={(e) => setModuleAddCount(mod.process_code, e.target.checked ? (addVal || 1) : 0)}
                                    className="w-[15px] h-[15px] accent-indigo-600 cursor-pointer"
                                  />
                                </td>
                                <td className="px-3 py-2">
                                  <div className="flex items-center gap-2">
                                    <IconComp size={14} className={isSelected ? 'text-accent shrink-0' : 'text-muted shrink-0'} />
                                    <span className="font-semibold text-ink">{mod.display_name}</span>
                                  </div>
                                </td>
                                <td data-label="Current" className="px-2.5 py-2 text-center font-semibold text-muted tabular-nums">
                                  {mod.licensed_seats}u
                                </td>
                                <td data-label="Rate / user / month" className="px-2.5 py-2 text-right font-semibold text-ink tabular-nums">
                                  ₹{mod.monthly_rate_per_user}
                                </td>
                                <td data-label="Add Seats" className="px-3 py-2 text-center">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      aria-label={`Decrease seats for ${mod.display_name}`}
                                      onClick={() => setModuleAddCount(mod.process_code, Math.max(0, addVal - 1))}
                                      disabled={addVal <= 0}
                                      className={`crm-saas-btn-secondary w-6 h-6 rounded border border-solid border-line-strong flex items-center justify-center p-0 ${
                                        addVal <= 0 ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
                                      }`}
                                    >
                                      <Minus size={12} />
                                    </button>
                                    <input
                                      type="number"
                                      aria-label={`Add seats for ${mod.display_name}`}
                                      min={0}
                                      max={10000}
                                      value={addVal}
                                      onChange={(e) => setModuleAddCount(mod.process_code, e.target.value)}
                                      className={`crm-saas-input w-14 h-[26px] text-center rounded border border-solid font-bold text-xs tabular-nums p-0 ${
                                        isSelected ? 'border-accent' : 'border-line-strong'
                                      }`}
                                    />
                                    <button
                                      type="button"
                                      aria-label={`Increase seats for ${mod.display_name}`}
                                      onClick={() => setModuleAddCount(mod.process_code, addVal + 1)}
                                      className="crm-saas-btn-secondary w-6 h-6 rounded border border-solid border-line-strong cursor-pointer flex items-center justify-center p-0"
                                    >
                                      <Plus size={12} />
                                    </button>
                                  </div>
                                </td>
                                <td data-label="New Total" className={`px-2.5 py-2 text-center font-bold tabular-nums ${isSelected ? 'text-accent' : 'text-muted'}`}>
                                  {mod.licensed_seats + addVal}u
                                </td>
                                <td data-label={`Cost (${daysRemaining}d)`} className={`px-3 py-2 text-right font-bold tabular-nums ${isSelected ? 'text-blue-700 dark:text-blue-300' : 'text-muted'}`}>
                                  ₹{rowCost.toLocaleString('en-IN')}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </WorkspaceDataTable>
                  </div>
                </>
              ) : (
                <div className="bg-raised border border-solid border-line rounded-xl p-5 mb-5">
                  <label className="block text-sm font-bold text-ink mb-1">
                    Expand Workspace-Wide User Capacity
                  </label>
                  <p className="m-0 mb-3.5 text-xs text-muted tabular-nums">
                    Increases total workspace seat limit ({currentSeatLimit} → {currentSeatLimit + additionalSeats}) across {(workspaceWideModules.length > 0 ? workspaceWideModules : activeBillableModules).length} workspace-wide modules @ ₹{workspaceRatePerUser}/user/mo.
                  </p>

                  <div className="flex items-center gap-3 mb-3 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setAdditionalSeats((prev) => Math.max(1, prev - 1))}
                      disabled={additionalSeats <= 1}
                      className={`crm-saas-btn-secondary w-10 h-10 rounded-lg border border-solid border-line-strong flex items-center justify-center font-bold ${
                        additionalSeats <= 1 ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
                      }`}
                    >
                      <Minus size={16} />
                    </button>

                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={additionalSeats}
                      onChange={(e) => setAdditionalSeats(Math.max(1, parseInt(e.target.value, 10) || 1))}
                      className="crm-saas-input w-24 h-10 text-center text-lg font-bold tabular-nums border border-solid border-line-strong"
                    />

                    <button
                      type="button"
                      onClick={() => setAdditionalSeats((prev) => prev + 1)}
                      className="crm-saas-btn-secondary w-10 h-10 rounded-lg border border-solid border-line-strong cursor-pointer flex items-center justify-center font-bold"
                    >
                      <Plus size={16} />
                    </button>

                    <span className="text-sm font-semibold text-ink tabular-nums">
                      Additional Workspace Seats (+{additionalSeats})
                    </span>
                  </div>

                  <div className="flex gap-1.5 flex-wrap">
                    {[1, 2, 5, 6, 10, 20].map((num) => (
                      <button
                        key={num}
                        type="button"
                        onClick={() => setAdditionalSeats(num)}
                        className={`px-2.5 py-1 text-xs rounded-md border border-solid cursor-pointer tabular-nums transition-colors ${
                          additionalSeats === num
                            ? 'font-bold bg-accent text-white border-accent'
                            : 'font-medium bg-surface text-muted border-line-strong hover:text-ink'
                        }`}
                      >
                        +{num} {num === 1 ? 'Seat' : 'Seats'}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* PRORATED PRICE SUMMARY */}
              <div className="bg-blue-500/10 border border-solid border-blue-500/25 rounded-xl px-5 py-4 flex items-center justify-between gap-4 flex-wrap mb-2">
                <div className="min-w-0">
                  <div className="text-xs text-blue-700 dark:text-blue-300 font-semibold tabular-nums">
                    {expansionMode === 'WORKSPACE'
                      ? `Prorated Cost (All Workspace Modules • ${daysRemaining} Days):`
                      : `Prorated Cost (${selectedExpansionRows.length} Module${selectedExpansionRows.length !== 1 ? 's' : ''} • ${daysRemaining} Days):`}
                  </div>
                  <div className="text-2xl font-extrabold text-blue-800 dark:text-blue-200 tabular-nums">
                    ₹{estimatedSeatAddonCost.toLocaleString('en-IN')} <span className="text-[11.5px] font-medium text-muted">(+ 18% GST)</span>
                  </div>
                  <div className="text-xs text-blue-600 dark:text-blue-400 font-semibold tabular-nums">
                    {expansionMode === 'WORKSPACE'
                      ? `+${additionalSeats} × ₹${workspaceRatePerUser}/u/mo × ${daysRemaining}/30d • Workspace limit: ${currentSeatLimit} → ${currentSeatLimit + additionalSeats}`
                      : selectedExpansionRows.length === 0
                        ? 'Enter +Seats in any module row(s) above (e.g. +6 in 3-4 modules) to generate 1 combined Proforma Invoice.'
                        : selectedExpansionRows.map(r => `${r.display_name} (+${r.addCount})`).join(' • ')}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleAddSeats}
                  disabled={loading || (expansionMode === 'MODULES' && selectedExpansionRows.length === 0)}
                  className={`px-5 py-3 border-0 rounded-lg text-sm font-bold text-white flex items-center gap-2 transition-colors ${
                    (loading || (expansionMode === 'MODULES' && selectedExpansionRows.length === 0))
                      ? 'bg-blue-400 cursor-not-allowed opacity-70'
                      : 'bg-blue-600 hover:bg-blue-700 cursor-pointer'
                  }`}
                >
                  {loading ? <RefreshCw size={16} className="animate-spin" /> : <UserPlus size={16} />}
                  {loading
                    ? 'Processing...'
                    : expansionMode === 'WORKSPACE'
                      ? `Request +${additionalSeats} Workspace Seats`
                      : selectedExpansionRows.length > 0
                        ? `Request Seats (${selectedExpansionRows.length} Mod${selectedExpansionRows.length > 1 ? 's' : ''})`
                        : 'Select Modules Above'}
                </button>
              </div>
            </div>
          )}

          {activeTab === 'MODULES' && (
            <div className="flex flex-col gap-3">
              <div className="text-[13px] text-muted mb-1">
                Request a proforma for additional features. Master Admin confirms payment and activation.
              </div>

              {catalog.map((proc) => {
                const isAlreadyActive = activeModuleKeysList.includes(proc.process_code);
                const isConfiguring = configuringModule?.process_code === proc.process_code;
                const IconComp = PROCESS_ICONS[proc.process_code] || Zap;
                const safeUsersCount = Math.max(1, Math.min(currentSeatLimit, parseInt(moduleUsers, 10) || 1));
                const estimatedModuleCost = Math.round(Number(proc.monthly_rate_per_user || 0) * safeUsersCount * proratedMultiplier * 100) / 100;
                const userPresets = [...new Set([5, 10, 25, 50, currentSeatLimit].filter(n => n >= 1 && n <= currentSeatLimit))];

                return (
                  <div
                    key={proc.process_code}
                    className={`border border-solid rounded-xl px-4 py-3.5 flex flex-col gap-3 transition-colors ${
                      isAlreadyActive
                        ? 'border-line bg-raised'
                        : isConfiguring
                          ? 'border-accent bg-indigo-500/8'
                          : 'border-line bg-surface'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                            isAlreadyActive
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-blue-500/12 text-blue-700 dark:text-blue-300'
                          }`}
                        >
                          <IconComp size={18} />
                        </div>

                        <div className="min-w-0">
                          <div className="font-bold text-sm text-ink">
                            {proc.display_name}
                          </div>
                          <div className="text-xs text-muted tabular-nums">
                            ₹{proc.monthly_rate_per_user} / user / mo
                          </div>
                        </div>
                      </div>

                      {isAlreadyActive ? (
                        <span className="inline-flex items-center gap-1 text-xs font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/25 px-2.5 py-1 rounded-md">
                          <CheckCircle2 size={14} /> Active
                        </span>
                      ) : requestedModules[proc.process_code] ? (
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            title={`Proforma: ${requestedModules[proc.process_code]}`}
                            className="inline-flex items-center gap-1 text-xs font-bold bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border border-solid border-indigo-500/25 px-2.5 py-1 rounded-md tabular-nums"
                          >
                            <Clock size={13} /> {requestedModules[proc.process_code]}
                          </span>
                          {pendingModuleInvoices[proc.process_code]?.invoiceNumber &&
                            pendingModuleInvoices[proc.process_code]?.totalPayable >= 1 && (
                              <CashfreeCheckoutButton
                                tenantId={tenantId}
                                invoiceNumber={pendingModuleInvoices[proc.process_code].invoiceNumber}
                                amount={pendingModuleInvoices[proc.process_code].totalPayable}
                                label={`Pay ₹${pendingModuleInvoices[proc.process_code].totalPayable.toLocaleString('en-IN')}`}
                                size="sm"
                                variant="emerald"
                                reloadOnSuccess={true}
                              />
                            )}
                        </div>
                      ) : isConfiguring ? (
                        <button
                          type="button"
                          onClick={() => setConfiguringModule(null)}
                          disabled={loading}
                          className="crm-saas-btn-secondary px-3 py-1.5 text-xs font-semibold border border-solid border-line-strong rounded-md cursor-pointer"
                        >
                          Cancel
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const suggested = Math.min(currentSeatLimit, Math.max(1, Number(subscription?.active_users_count) || Math.min(10, currentSeatLimit)));
                            setConfiguringModule(proc);
                            setModuleUsers(suggested);
                            setErrorMsg(null);
                            setSuccessMsg(null);
                          }}
                          disabled={loading}
                          className={`crm-saas-btn-primary px-3.5 py-2 text-xs font-bold border-0 rounded-md inline-flex items-center gap-1.5 ${
                            loading ? 'cursor-not-allowed' : 'cursor-pointer'
                          } ${loading && requestingModule !== proc.process_code ? 'opacity-65' : 'opacity-100'}`}
                        >
                          <Sparkles size={14} />
                          Request Module
                        </button>
                      )}
                    </div>

                    {isConfiguring && !isAlreadyActive && !requestedModules[proc.process_code] && (
                      <div className="p-3.5 rounded-lg bg-surface border border-solid border-indigo-500/30 flex flex-col gap-2.5">
                        <div className="flex justify-between items-center flex-wrap gap-2">
                          <span className="text-xs font-bold text-ink tabular-nums">
                            How many users need {proc.display_name}? (Max {currentSeatLimit})
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setModuleUsers(Math.max(1, safeUsersCount - 1))}
                              className="crm-saas-btn-secondary w-[30px] h-[30px] rounded-md border border-solid border-line-strong cursor-pointer flex items-center justify-center p-0"
                            >
                              <Minus size={13} />
                            </button>
                            <input
                              type="number"
                              min={1}
                              max={currentSeatLimit}
                              value={moduleUsers}
                              onChange={(e) => {
                                const val = parseInt(e.target.value, 10);
                                setModuleUsers(Number.isNaN(val) ? '' : Math.max(1, Math.min(currentSeatLimit, val)));
                              }}
                              className="crm-saas-input w-[74px] h-[30px] text-center rounded-md border border-solid border-indigo-500/40 font-bold text-[13.5px] tabular-nums p-0"
                            />
                            <button
                              type="button"
                              onClick={() => setModuleUsers(Math.min(currentSeatLimit, safeUsersCount + 1))}
                              className="crm-saas-btn-secondary w-[30px] h-[30px] rounded-md border border-solid border-line-strong cursor-pointer flex items-center justify-center p-0"
                            >
                              <Plus size={13} />
                            </button>
                          </div>
                        </div>

                        <div className="flex gap-1.5 flex-wrap">
                          {userPresets.map(n => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => setModuleUsers(n)}
                              className={`px-2 py-0.5 text-[11.5px] rounded-md border border-solid cursor-pointer tabular-nums transition-colors ${
                                safeUsersCount === n
                                  ? 'font-bold border-accent bg-accent text-white'
                                  : 'font-medium border-line-strong bg-raised text-ink hover:bg-surface'
                              }`}
                            >
                              {n === currentSeatLimit ? `All (${n})` : `${n} Users`}
                            </button>
                          ))}
                        </div>

                        <div className="flex items-center justify-between flex-wrap gap-2.5 bg-blue-500/10 border border-solid border-blue-500/25 rounded-lg px-3.5 py-2.5">
                          <div>
                            <div className="text-[11.5px] text-blue-700 dark:text-blue-300 font-semibold tabular-nums">
                              Prorated Cost ({safeUsersCount} User{safeUsersCount > 1 ? 's' : ''} × ₹{proc.monthly_rate_per_user}/mo • {daysRemaining} Days):
                            </div>
                            <div className="text-lg font-extrabold text-blue-800 dark:text-blue-200 tabular-nums">
                              ₹{estimatedModuleCost.toLocaleString('en-IN')} <span className="text-[11px] font-medium text-muted">(+ 18% GST)</span>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleUnlockModule(proc.process_code, safeUsersCount)}
                            disabled={loading || !(safeUsersCount >= 1)}
                            className={`crm-saas-btn-primary px-4 py-2 text-xs font-bold border-0 rounded-md inline-flex items-center gap-1.5 ${
                              loading ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
                            }`}
                          >
                            {requestingModule === proc.process_code ? <RefreshCw size={14} className="animate-spin" /> : <Sparkles size={14} />}
                            {requestingModule === proc.process_code ? 'Requesting...' : `Confirm Request (${safeUsersCount} Users)`}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* FOOTER */}
        <div className="px-6 py-3.5 border-0 border-t border-solid border-line flex items-center justify-between text-xs text-muted bg-raised">
          <div className="flex items-center gap-1.5">
            <ShieldCheck size={14} className="text-emerald-500 shrink-0" />
            <span>Enterprise Multi-Tenant SaaS Licensing</span>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="crm-saas-btn-secondary px-3.5 py-1.5 rounded-md text-xs font-semibold border border-solid border-line cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
