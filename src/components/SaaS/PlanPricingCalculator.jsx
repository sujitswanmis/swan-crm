'use client';

import React, { useState, useEffect } from 'react';
import {
  Check,
  Zap,
  PhoneCall,
  FileSpreadsheet,
  CheckSquare,
  ListTodo,
  Clock,
  UserCheck,
  Building2,
  Users,
  Calendar,
  Sparkles,
  ShieldCheck,
  HelpCircle,
  Plus,
  Minus
} from 'lucide-react';
import { getProcessCatalog, getCycleDiscounts } from '@/app/actions/saasSubscription';
import { calculateSaasPrice, SAAS_INTERNAL_KEYS } from '@/lib/saasBilling';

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

const CATEGORY_COLORS = {
  SALES: 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border border-solid border-blue-500/25',
  TELEPHONY: 'bg-purple-500/12 text-purple-700 dark:text-purple-300 border border-solid border-purple-500/25',
  COMBO: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-solid border-amber-500/25',
  OPERATIONS: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/25',
  HR: 'bg-red-500/12 text-red-700 dark:text-red-300 border border-solid border-red-500/25'
};

export default function PlanPricingCalculator({
  initialProcessCodes = ['LEADS_WITH_CALLING'],
  initialSeats = 5,
  initialCycle = 'YEARLY',
  catalogOverride = null,
  cyclesOverride = null,
  showHeading = true,
  onPlanChange = null,
  onProceed = null,
  proceedButtonText = 'Select Plan & Continue',
  onSaveDraft = null,
  draftButtonText = 'Save as Draft 📝'
}) {
  const [loadedCatalog, setCatalog] = useState([]);
  const catalog = catalogOverride || loadedCatalog;
  const [loadedCycles, setCycles] = useState([]);
  const cycles = cyclesOverride || loadedCycles;
  const [loading, setLoading] = useState(() => !(catalogOverride && cyclesOverride));

  const [selectedProcesses, setSelectedProcesses] = useState(initialProcessCodes);
  const [seatCount, setSeatCount] = useState(Math.max(1, parseInt(initialSeats, 10) || 5));
  const [selectedCycle, setSelectedCycle] = useState(initialCycle);

  // Negotiated Deal Custom Inputs
  const [customDiscount, setCustomDiscount] = useState(null);
  const [customDealPrice, setCustomDealPrice] = useState('');
  const [dealNotes, setDealNotes] = useState('');

  useEffect(() => {
    if (catalogOverride && cyclesOverride) return;
    let isMounted = true;
    async function loadData() {
      try {
        const [catRes, cycRes] = await Promise.all([
          getProcessCatalog(),
          getCycleDiscounts()
        ]);
        if (!isMounted) return;
        if (!catRes.success || !cycRes.success) throw new Error(catRes.error || cycRes.error || 'Pricing is unavailable.');
        if (catRes.success) setCatalog(catRes.catalog.filter(p => p.is_active !== false && !SAAS_INTERNAL_KEYS.has(p.process_code)));
        if (cycRes.success) setCycles(cycRes.cycles);
      } catch (err) {
        console.error('PlanPricingCalculator load error:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    loadData();
    return () => {
      isMounted = false;
    };
  }, [catalogOverride, cyclesOverride]);

  const toggleProcess = (code) => {
    setSelectedProcesses((prev) => {
      let updated;
      if (prev.includes(code)) {
        if (prev.length === 1) return prev; // Keep at least one
        updated = prev.filter((c) => c !== code);
      } else {
        // Mutually exclusive handling: if choosing LEADS_WITH_CALLING, uncheck LEADS_ONLY and CALLING_STANDALONE
        if (code === 'LEADS_WITH_CALLING') {
          updated = [...prev.filter((c) => c !== 'LEADS_ONLY' && c !== 'CALLING_STANDALONE'), code];
        } else if (code === 'LEADS_ONLY' || code === 'CALLING_STANDALONE') {
          updated = [...prev.filter((c) => c !== 'LEADS_WITH_CALLING'), code];
        } else {
          updated = [...prev, code];
        }
      }
      return updated;
    });
  };

  const selectAll = () => {
    const all = catalog.filter(p => p.is_active !== false && !['LEADS_ONLY','CALLING_STANDALONE'].includes(p.process_code)).map((p) => p.process_code);
    setSelectedProcesses(all);
  };

  const selectCoreCrm = () => {
    setSelectedProcesses(['LEADS_WITH_CALLING']);
  };

  // Pricing math
  const activeCycle = cycles.find((c) => c.cycle_code === selectedCycle) || {
    cycle_code: 'YEARLY',
    months_count: 12,
    discount_percent: 20
  };

  const months = activeCycle.months_count || 1;
  const standardDiscountPercent = Number(activeCycle.discount_percent || 0);
  const discountPercent = customDiscount !== null ? customDiscount : standardDiscountPercent;

  const selectedItems = catalog.filter((p) => selectedProcesses.includes(p.process_code) && p.is_active !== false);
  const ratePerSeatMonthly = selectedItems.reduce(
    (sum, item) => sum + Number(item.monthly_rate_per_user || 0),
    0
  );

  let pricingError = '';
  let calculation = { rate:ratePerSeatMonthly,gross:0,discountAmount:0,amount:0 };
  try {
    if (!selectedItems.length || selectedItems.length !== selectedProcesses.length) throw new Error('Choose available modules.');
    calculation = calculateSaasPrice({items:selectedItems,seats:seatCount,months,discountPercent});
    if (customDealPrice !== '') calculateSaasPrice({items:selectedItems,seats:seatCount,months,discountPercent,dealPrice:customDealPrice});
  } catch (error) { pricingError = error.message; }
  const monthlySubtotal = ratePerSeatMonthly * seatCount;
  const grossTotal = calculation.gross;
  const discountAmount = calculation.discountAmount;
  const netTotal = calculation.amount;
  const finalAgreedAmount = customDealPrice !== '' && !pricingError ? Number(customDealPrice) : netTotal;

  const effectiveDiscountPercent = customDealPrice !== '' && grossTotal > 0
    ? Math.max(0, Math.round(((grossTotal - finalAgreedAmount) / grossTotal) * 100))
    : discountPercent;

  const effectiveMonthlyPerSeat =
    months > 0 && seatCount > 0 ? Math.round(finalAgreedAmount / (months * seatCount)) : 0;

  // Notify parent of updates
  useEffect(() => {
    if (onPlanChange && !loading) {
      onPlanChange({
        dealPrice:finalAgreedAmount,
        discountPercent:effectiveDiscountPercent,
        planPrice:grossTotal,
        dealNotes,
        processCodes: selectedProcesses,
        seats: seatCount,
        cycleCode: selectedCycle,
        calculation: {
          ratePerSeatMonthly,
          seatCount,
          months,
          discountPercent,
          monthlySubtotal,
          grossTotal,
          discountAmount,
          netTotal,
          effectiveMonthlyPerSeat
        }
      });
    }
  }, [
    selectedProcesses,
    seatCount,
    selectedCycle,
    ratePerSeatMonthly,
    months,
    discountPercent,
    monthlySubtotal,
    grossTotal,
    discountAmount,
    netTotal,
    effectiveMonthlyPerSeat,
    onPlanChange,
    finalAgreedAmount,
    effectiveDiscountPercent,
    dealNotes,
    loading
  ]);

  const presetSeats = [1, 5, 10, 25, 50, 100];

  return (
    <div className="w-full min-w-0">
      {showHeading && (
        <div className="mb-5">
          <div className="flex items-center gap-2 mb-1">
            <Sparkles size={20} className="text-accent shrink-0" />
            <h3 className="m-0 text-lg font-bold text-ink">
              Custom SaaS Plan &amp; Pricing Calculator
            </h3>
          </div>
          <p className="m-0 text-[13.5px] text-muted">
            Select only the modules your organization requires. Scale, add seats, or upgrade anytime.
          </p>
        </div>
      )}

      {/* QUICK PRESET FILTERS */}
      <div className="flex items-center justify-between flex-wrap gap-2 mb-4 pb-3 border-0 border-b border-solid border-line">
        <div className="text-[13.5px] font-semibold text-ink tabular-nums">
          Select Modules ({selectedProcesses.length} Selected):
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={selectCoreCrm}
            className="px-2.5 py-1.5 text-xs font-semibold bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 border-0 rounded-md cursor-pointer transition-colors"
          >
            Core CRM (Calling+Leads)
          </button>
          <button
            type="button"
            onClick={selectAll}
            className="crm-saas-btn-secondary px-2.5 py-1.5 text-xs font-semibold text-muted border border-solid border-line rounded-md cursor-pointer"
          >
            All 8 Modules (Complete Suite)
          </button>
        </div>
      </div>

      {/* 8 PROCESSES GRID */}
      <div className="grid gap-3 mb-5 grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))]">
        {catalog.map((proc) => {
          const isSelected = selectedProcesses.includes(proc.process_code);
          const IconComp = PROCESS_ICONS[proc.process_code] || Zap;
          const catBadgeClass = CATEGORY_COLORS[proc.category] || CATEGORY_COLORS.SALES;

          return (
            <button
              type="button"
              key={proc.process_code}
              aria-pressed={isSelected}
              onClick={() => toggleProcess(proc.process_code)}
              className={`crm-saas-card crm-saas-card-interactive relative flex flex-col justify-between min-w-0 p-4 cursor-pointer text-left text-ink border border-solid ${
                isSelected
                  ? 'border-accent bg-indigo-500/10 ring-1 ring-accent'
                  : 'border-line'
              }`}
            >
              <div>
                <div className="flex items-start justify-between mb-1.5">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                      isSelected ? 'bg-accent text-white' : 'bg-raised text-muted'
                    }`}
                  >
                    <IconComp size={18} />
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded ${catBadgeClass}`}>
                      {proc.category}
                    </span>
                    <div
                      className={`w-[18px] h-[18px] rounded-[5px] border-2 border-solid flex items-center justify-center text-white transition-colors ${
                        isSelected ? 'border-accent bg-accent' : 'border-line-strong bg-surface'
                      }`}
                    >
                      {isSelected && <Check size={13} strokeWidth={3} />}
                    </div>
                  </div>
                </div>

                <div className="font-bold text-sm text-ink mb-1">
                  {proc.display_name}
                </div>
                <div className="text-xs text-muted leading-snug mb-2">
                  {proc.description}
                </div>
              </div>

              <div className="flex items-baseline justify-between pt-2 border-0 border-t border-solid border-line">
                <div className="text-[11.5px] text-muted">Per User / Month:</div>
                <div className="text-base font-extrabold text-ink tabular-nums">
                  ₹{proc.monthly_rate_per_user}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* USER SEATS & BILLING CYCLES ROW */}
      <div className="grid gap-4 mb-5 p-4 bg-raised border border-solid border-line rounded-xl grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))]">
        {/* SEATS SELECTOR */}
        <div>
          <div className="flex items-center gap-1.5 mb-1">
            <Users size={16} className="text-accent shrink-0" />
            <label className="text-sm font-bold text-ink">
              Number of User Seats:
            </label>
          </div>
          <p className="m-0 mb-2.5 text-xs text-muted">
            Total team members who will access the CRM
          </p>

          <div className="flex items-center gap-2 mb-2.5">
            <button
              type="button"
              onClick={() => setSeatCount((prev) => Math.max(1, prev - 1))}
              disabled={seatCount <= 1}
              className={`crm-saas-btn-secondary w-9 h-9 rounded-lg border border-solid border-line-strong flex items-center justify-center font-bold ${
                seatCount <= 1 ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
              }`}
            >
              <Minus size={15} />
            </button>

            <input
              type="number"
              min={1}
              max={10000}
              value={seatCount}
              onChange={(e) => setSeatCount(e.target.value === '' ? '' : Number(e.target.value))}
              className="crm-saas-input w-20 h-9 text-center text-lg font-bold tabular-nums border border-solid border-line-strong"
            />

            <button
              type="button"
              onClick={() => setSeatCount((prev) => prev + 1)}
              className="crm-saas-btn-secondary w-9 h-9 rounded-lg border border-solid border-line-strong cursor-pointer flex items-center justify-center font-bold"
            >
              <Plus size={15} />
            </button>
            <span className="text-[13.5px] font-semibold text-muted">Users</span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {presetSeats.map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => setSeatCount(cnt)}
                className={`px-2 py-1 text-xs rounded-md border border-solid cursor-pointer tabular-nums transition-colors ${
                  seatCount === cnt
                    ? 'font-bold bg-accent text-white border-accent'
                    : 'font-medium bg-surface text-muted border-line-strong hover:text-ink'
                }`}
              >
                {cnt} {cnt === 1 ? 'Seat' : 'Seats'}
              </button>
            ))}
          </div>
        </div>

        {/* BILLING CYCLE SELECTOR */}
        <div>
          <div className="flex items-center gap-1.5 mb-1">
            <Calendar size={16} className="text-accent shrink-0" />
            <label className="text-sm font-bold text-ink">
              Billing Cycle &amp; Term:
            </label>
          </div>
          <p className="m-0 mb-2.5 text-xs text-muted">
            Longer commitments receive higher discounts
          </p>

          <div className="grid grid-cols-2 gap-2">
            {cycles.map((cyc) => {
              const isSelected = selectedCycle === cyc.cycle_code;
              const hasDiscount = Number(cyc.discount_percent) > 0;
              return (
                <button
                  type="button"
                  key={cyc.cycle_code}
                  onClick={() => setSelectedCycle(cyc.cycle_code)}
                  className={`rounded-lg px-3 py-2 cursor-pointer relative text-left transition-colors border-solid ${
                    isSelected
                      ? 'border-2 border-accent bg-surface shadow-xs'
                      : 'border border-line-strong bg-canvas hover:bg-surface'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className={`text-[13px] text-ink ${isSelected ? 'font-bold' : 'font-semibold'}`}>
                       {cyc.display_name}
                    </span>
                    {hasDiscount && (
                      <span className="text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/25 px-1.5 py-0.5 rounded tabular-nums">
                        {cyc.discount_percent}% OFF
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {pricingError && (
        <div role="alert" className="text-red-600 dark:text-red-400 bg-red-500/10 border border-solid border-red-500/25 rounded-lg p-3 mb-3 text-sm font-medium">
          {pricingError}
        </div>
      )}
      {/* PRICE SUMMARY CARD */}
      <div className="bg-gradient-to-br from-indigo-950 to-indigo-900 text-white rounded-2xl p-5 sm:px-6 shadow-[0_8px_24px_rgba(49,46,129,0.25)] flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-0 border-b border-solid border-white/15 pb-4">
          <div>
            <div className="text-xs text-indigo-200 uppercase tracking-wider font-medium">
              Plan Pricing Summary &amp; Agreed Deal Total
            </div>
            <div className="flex items-baseline gap-2 mt-1 flex-wrap">
              <span className="text-3xl sm:text-[2.1rem] font-extrabold tabular-nums">₹{finalAgreedAmount.toLocaleString('en-IN')}</span>
              <span className="text-sm text-indigo-300 tabular-nums">
                / {activeCycle.display_name} ({seatCount} Users)
              </span>
            </div>
          </div>

          <div className="text-right">
            <div className="text-xs text-indigo-200">Effective Rate Per User:</div>
            <div className="text-xl font-bold text-emerald-400 tabular-nums">
              ₹{effectiveMonthlyPerSeat} / mo
            </div>
          </div>
        </div>

        {/* MATH BREAKDOWN */}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,140px),1fr))] gap-3 text-xs text-indigo-100">
          <div>
            <span className="opacity-75">Selected Module Rate:</span>
            <div className="font-bold text-[15px] tabular-nums">₹{ratePerSeatMonthly} / user / mo</div>
          </div>
          <div>
            <span className="opacity-75">Gross Amount (MRP):</span>
            <div className="font-bold text-[15px] tabular-nums">₹{grossTotal.toLocaleString('en-IN')}</div>
          </div>
          <div>
            <span className="opacity-75 tabular-nums">Effective Discount ({effectiveDiscountPercent}%):</span>
            <div className="font-bold text-[15px] text-emerald-300 tabular-nums">
              - ₹{Math.max(0, grossTotal - finalAgreedAmount).toLocaleString('en-IN')}
            </div>
          </div>
          <div>
            <span className="opacity-75">Final Agreed Deal:</span>
            <div className="font-extrabold text-[15px] text-emerald-400 tabular-nums">
              ₹{finalAgreedAmount.toLocaleString('en-IN')}
            </div>
          </div>
        </div>

        {/* NEGOTIATED DEAL & CUSTOM PRICING INPUTS */}
        <div className="bg-white/10 border border-solid border-white/20 rounded-xl p-4">
          <div className="flex items-center gap-1.5 mb-2.5 text-amber-200 font-bold text-sm">
            <Sparkles size={15} /> 🤝 Negotiated Deal &amp; Final Agreed Pricing (डील की तय कीमत)
          </div>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,180px),1fr))] gap-3">
            <div>
              <label className="block text-xs text-indigo-200 mb-1">
                Catalog / Plan Price (MRP)
              </label>
              <div className="text-base font-bold text-white py-1.5 tabular-nums">
                ₹{grossTotal.toLocaleString('en-IN')}
              </div>
            </div>

            <div>
              <label className="block text-xs text-indigo-200 mb-1">
                Negotiated Discount (%):
              </label>
              <input
                type="number"
                min="0"
                max="100"
                placeholder={`${discountPercent}%`}
                value={customDiscount !== null ? customDiscount : discountPercent}
                onChange={(e) => {
                  const val = e.target.value === '' ? null : Number(e.target.value);
                  setCustomDiscount(val);
                  setCustomDealPrice('');
                }}
                className="crm-saas-input w-full px-2.5 py-2 border border-solid border-white/30 bg-white/15 text-white placeholder:text-indigo-200/70 font-bold text-sm tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs text-emerald-300 font-bold mb-1">
                Actual Agreed Deal Price (₹ Final):
              </label>
              <input
                type="number"
                min="0"
                placeholder={String(netTotal)}
                value={customDealPrice !== '' ? customDealPrice : ''}
                onChange={(e) => {
                  setCustomDealPrice(e.target.value);
                }}
                className="crm-saas-input w-full px-2.5 py-2 border border-solid border-emerald-400 bg-black/25 text-emerald-300 placeholder:text-emerald-300/60 font-extrabold text-base tabular-nums"
              />
            </div>
          </div>

          <div className="mt-2.5">
            <label className="block text-[11.5px] text-indigo-200 mb-1">
              Deal Notes / Remarks (Kitna me deal close hua tha):
            </label>
            <input
              type="text"
              placeholder="e.g. Special yearly deal agreed by management"
              value={dealNotes}
              onChange={(e) => setDealNotes(e.target.value)}
              className="crm-saas-input w-full px-2.5 py-1.5 border border-solid border-white/25 bg-white/10 text-white placeholder:text-indigo-200/60 text-xs"
            />
          </div>
        </div>

        {/* TELECOM EXCLUSION NOTICE */}
        <div className="text-xs text-indigo-200 bg-white/10 px-3.5 py-2 rounded-lg flex items-center gap-2">
          <ShieldCheck size={16} className="text-sky-400 shrink-0" />
          <span>
            <strong>Note:</strong> Includes software &amp; WebRTC platform license. Cloud telephony carrier minute charges are billed separately.
          </span>
        </div>

        <div className="flex gap-3 mt-1 flex-wrap">
          {onSaveDraft && (
            <button
              type="button"
              onClick={() => {
                if (pricingError || loading) return;
                onSaveDraft({
                  processCodes: selectedProcesses,
                  seats: seatCount,
                  cycleCode: selectedCycle,
                  dealPrice: finalAgreedAmount,
                  discountPercent: effectiveDiscountPercent,
                  planPrice: grossTotal,
                  dealNotes,
                  calculation: {
                    ratePerSeatMonthly,
                    seatCount,
                    months,
                    discountPercent: effectiveDiscountPercent,
                    monthlySubtotal,
                    grossTotal,
                    discountAmount: Math.max(0, grossTotal - finalAgreedAmount),
                    netTotal: finalAgreedAmount,
                    effectiveMonthlyPerSeat
                  }
                });
              }}
              className="flex-1 min-w-[160px] py-3.5 px-4 bg-white/12 hover:bg-white/20 text-white border border-solid border-white/30 rounded-lg text-[15px] font-semibold cursor-pointer transition-colors"
            >
              {draftButtonText}
            </button>
          )}

          {onProceed && (
            <button
              type="button"
              onClick={() => {
                if (pricingError || loading) return;
                onProceed({
                  processCodes: selectedProcesses,
                  seats: seatCount,
                  cycleCode: selectedCycle,
                  dealPrice: finalAgreedAmount,
                  discountPercent: effectiveDiscountPercent,
                  planPrice: grossTotal,
                  dealNotes,
                  calculation: {
                    ratePerSeatMonthly,
                    seatCount,
                    months,
                    discountPercent: effectiveDiscountPercent,
                    monthlySubtotal,
                    grossTotal,
                    discountAmount: Math.max(0, grossTotal - finalAgreedAmount),
                    netTotal: finalAgreedAmount,
                    effectiveMonthlyPerSeat
                  }
                });
              }}
              className={`crm-saas-btn-primary min-w-[200px] py-3.5 px-4 border-0 text-base font-bold cursor-pointer ${
                onSaveDraft ? 'flex-[1.5]' : 'flex-1'
              }`}
            >
              {proceedButtonText}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
