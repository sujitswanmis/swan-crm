'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  X, CheckCircle2, Clock, AlertTriangle, ArrowRight, ShieldAlert,
  FileText, Truck, DollarSign, Layers, Sparkles, Info
} from 'lucide-react';
import { updateOrderLifecycleStatus, dispatchPartialLot } from '@/app/actions/orderFulfillment';

// Format Date in IST (+05:30)
function formatIST(isoDate) {
  if (!isoDate) return '-';
  try {
    const d = new Date(isoDate);
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }).format(d);
  } catch (_) {
    return String(isoDate);
  }
}

export default function StageActionModal({
  order,
  targetStage,
  isOpen,
  onClose,
  onSuccess,
  userName = 'Operations',
  tenantId = 'TNT00002',
  tatMode = 'DYNAMIC',
  allowPartialSplit = true,
  autoSkipBalanceOnFullAdvance = true
}) {
  const [customValues, setCustomValues] = useState({});
  const [note, setNote] = useState('');
  const [isPartialLot, setIsPartialLot] = useState(false);
  const [productAllocations, setProductAllocations] = useState([]);
  const [partialLotData, setPartialLotData] = useState({
    lot_no: 'Lot-A',
    dispatched_qty: 1,
    remaining_qty: 0,
    transporter_name: '',
    lr_number: '',
    vehicle_number: ''
  });

  const isChildOrder = Boolean(order?.order_number?.endsWith('-B'));
  const canSplitLot = allowPartialSplit && !isChildOrder && (targetStage?.id === 'S07' || targetStage?.id === 'S12');

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Calculate Planned Timestamp and SLA Status
  const slaInfo = useMemo(() => {
    if (!order || !targetStage) return null;

    const tatHours = Number(targetStage.tat_hours) || 4;
    const history = Array.isArray(order.stage_history) ? order.stage_history : [];
    const lastStage = history[history.length - 1];

    // Base timestamp: last stage actual timestamp or order created_at
    const baseDate = lastStage?.actual_timestamp ? new Date(lastStage.actual_timestamp) : new Date(order.created_at || Date.now());
    const plannedDate = new Date(baseDate.getTime() + (tatHours * 60 * 60 * 1000));
    const now = new Date();

    const isBreached = now.getTime() > plannedDate.getTime();
    const diffHours = Math.abs((now.getTime() - plannedDate.getTime()) / (1000 * 60 * 60)).toFixed(1);

    return {
      plannedDateISO: plannedDate.toISOString(),
      plannedFormatted: formatIST(plannedDate),
      isBreached,
      diffHours
    };
  }, [order, targetStage]);

  // Initialize custom fields and smart defaults
  useEffect(() => {
    if (!order || !targetStage) return;

    const initial = {};
    const fields = targetStage.custom_fields || [];
    const totalQty = Number(order.total_ordered_qty) || 1;
    const totalAmount = Number(order.total_amount) || 0;

    fields.forEach(f => {
      let val = f.default_value ?? '';

      // Smart Defaults based on field ID & order data
      if (f.id === 'dealer_po_no' && order.dealer_po_no) val = order.dealer_po_no;
      if (f.id === 'pi_number' && order.pi_number) val = order.pi_number;
      if (f.id === 'advance_target_amount') val = Math.round(totalAmount * 0.3);
      if (f.id === 'advance_received_amount') val = Math.round(totalAmount * 0.3);
      if (f.id === 'balance_amount_requested') val = Math.round(totalAmount * 0.7);
      if (f.id === 'units_ready_count') val = totalQty;
      if (f.id === 'tax_invoice_number' && order.invoice_number) val = order.invoice_number;
      if (f.id === 'final_billed_amount') val = totalAmount;
      if (f.id === 'eway_bill_no' && order.eway_bill_no) val = order.eway_bill_no;
      if (f.id === 'transporter_name' && order.transporter_name) val = order.transporter_name;
      if (f.id === 'lr_number' && order.lr_number) val = order.lr_number;
      if (f.id === 'vehicle_number' && order.vehicle_number) val = order.vehicle_number;
      if (f.id === 'actual_delivery_date') {
        val = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
      }

      initial[f.id] = val;
    });

    setCustomValues(initial);
    setNote(targetStage.default_note || '');
    setErrorMsg('');
    // Initialize product-wise allocations from order_line_items or fallback
    const rawItems = Array.isArray(order.order_line_items) && order.order_line_items.length > 0
      ? order.order_line_items
      : [{ product: order.product_name || 'Standard Product', qty: totalQty }];

    // Check if there was already a partial lot split recorded in history (e.g. S07)
    const previousSplit = Array.isArray(order.stage_history) && [...order.stage_history].reverse().find(h =>
      (h.stage_id === 'PARTIAL_LOT_DISPATCH' || h.stage_id === 'S07') &&
      Array.isArray(h.product_allocations) && h.product_allocations.length > 0
    );

    let initialAlloc = [];
    let initialIsPartial = false;
    let initialDispatched = totalQty;
    let initialRemaining = 0;

    if (previousSplit && (targetStage.id === 'S12' || targetStage.id === 'S11' || targetStage.id === 'S10' || targetStage.id === 'S07')) {
      initialIsPartial = true;
      initialAlloc = previousSplit.product_allocations.map((p, idx) => ({
        id: idx,
        product: p.product,
        ordered_qty: Number(p.ordered_qty) || 1,
        ready_qty: Number(p.ready_qty) || 0,
        remaining_qty: Number(p.remaining_qty) || 0
      }));
      initialDispatched = Number(previousSplit.dispatched_qty) || initialAlloc.reduce((sum, it) => sum + it.ready_qty, 0);
      initialRemaining = Number(previousSplit.remaining_qty) || initialAlloc.reduce((sum, it) => sum + it.remaining_qty, 0);

      // Auto-set dispatch_scope if present in stage custom fields
      if (initial.dispatch_scope !== undefined) {
        initial.dispatch_scope = 'Partial Order Dispatch';
      }
    } else {
      initialAlloc = rawItems.map((it, idx) => {
        const q = Number(it.qty) || 1;
        return {
          id: idx,
          product: it.product || it.name || `Product #${idx + 1}`,
          ordered_qty: q,
          ready_qty: q,
          remaining_qty: 0
        };
      });
      initialDispatched = initialAlloc.reduce((sum, it) => sum + it.ready_qty, 0);
      initialRemaining = initialAlloc.reduce((sum, it) => sum + it.remaining_qty, 0);
    }

    setIsPartialLot(initialIsPartial);
    setProductAllocations(initialAlloc);

    setPartialLotData({
      lot_no: 'Lot-A',
      dispatched_qty: initialDispatched,
      remaining_qty: initialRemaining,
      transporter_name: order.transporter_name || '',
      lr_number: order.lr_number || '',
      vehicle_number: order.vehicle_number || ''
    });
  }, [order, targetStage]);

  if (!isOpen || !order || !targetStage) return null;

  const handleCustomChange = (fieldId, val) => {
    setCustomValues(prev => ({ ...prev, [fieldId]: val }));
  };

  const handleProductAllocChange = (index, val) => {
    setProductAllocations(prev => {
      const updated = [...prev];
      const item = updated[index];
      if (!item) return prev;

      const numVal = Math.min(item.ordered_qty, Math.max(0, Number(val) || 0));
      const rem = Math.max(0, item.ordered_qty - numVal);

      updated[index] = {
        ...item,
        ready_qty: numVal,
        remaining_qty: rem
      };

      const totalDispatched = updated.reduce((sum, it) => sum + (Number(it.ready_qty) || 0), 0);
      const totalRemaining = updated.reduce((sum, it) => sum + (Number(it.remaining_qty) || 0), 0);

      setPartialLotData(d => ({
        ...d,
        dispatched_qty: totalDispatched,
        remaining_qty: totalRemaining
      }));

      return updated;
    });
  };

  const handlePartialLotChange = (field, val) => {
    const totalQty = Number(order.total_ordered_qty) || 1;
    let updated = { ...partialLotData, [field]: val };
    if (field === 'dispatched_qty') {
      const dQty = Math.min(totalQty, Math.max(0, Number(val) || 0));
      updated.dispatched_qty = dQty;
      updated.remaining_qty = Math.max(0, totalQty - dQty);

      // Distribute dQty sequentially across product allocations
      setProductAllocations(prev => {
        let remainingToDistribute = dQty;
        return prev.map(item => {
          const alloc = Math.min(item.ordered_qty, remainingToDistribute);
          remainingToDistribute = Math.max(0, remainingToDistribute - alloc);
          return {
            ...item,
            ready_qty: alloc,
            remaining_qty: Math.max(0, item.ordered_qty - alloc)
          };
        });
      });
    }
    setPartialLotData(updated);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    // Check mandatory fields
    const fields = targetStage.custom_fields || [];
    for (const f of fields) {
      if (f.required) {
        const val = customValues[f.id];
        if (val === undefined || val === null || val === '') {
          setErrorMsg(`Please fill required field: "${f.label}"`);
          return;
        }
      }
    }

    setSaving(true);
    setErrorMsg('');

    try {
      if (!isChildOrder && isPartialLot && (targetStage.id === 'S07' || targetStage.id === 'S12')) {
        // Dispatch partial lot
        const lotRes = await dispatchPartialLot(order.id, {
          ...partialLotData,
          product_allocations: productAllocations,
          notes: note
        }, userName, tenantId);

        if (!lotRes.success) throw new Error(lotRes.error);
      }

      // Advance stage
      const res = await updateOrderLifecycleStatus(order.id, {
        delivery_status: targetStage.id,
        stage_id: targetStage.id,
        stage_name: targetStage.name,
        department: targetStage.department,
        tat_hours: targetStage.tat_hours,
        planned_timestamp: slaInfo?.plannedDateISO,
        tat_breached: slaInfo?.isBreached,
        action_by: userName,
        notes: note,
        custom_fields_data: customValues,
        transporter_name: customValues.transporter_name || order.transporter_name,
        lr_number: customValues.lr_number || order.lr_number,
        vehicle_number: customValues.vehicle_number || order.vehicle_number,
        eway_bill_no: customValues.eway_bill_no || order.eway_bill_no,
        actual_delivery_date: customValues.actual_delivery_date
      }, tenantId);

      if (res.success) {
        if (onSuccess) onSuccess(res.order);
        onClose();
      } else {
        setErrorMsg(res.error || 'Failed to update order stage.');
      }
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="crm-saas-modal-backdrop z-[1100]">
      <div className="crm-saas-modal w-full max-w-[820px] max-h-[90vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-5 border-0 border-b border-solid border-line flex justify-between items-center bg-surface">
          <div>
            <div className="flex items-center gap-2.5">
              <span
                className="text-[0.76rem] font-extrabold px-2.5 py-0.5 rounded-md border border-solid tabular-nums"
                style={{
                  background: `${targetStage.color || '#3b82f6'}20`,
                  color: targetStage.color || '#3b82f6',
                  borderColor: `${targetStage.color || '#3b82f6'}40`
                }}
              >
                STEP {targetStage.id}
              </span>
              <h3 className="m-0 text-[1.15rem] font-extrabold text-ink">
                {targetStage.name}
              </h3>
            </div>
            <p className="m-0 mt-1 text-[0.8rem] text-muted tabular-nums">
              {targetStage.assigned_emp_name ? (
                <span>Incharge: <strong className="text-emerald-500">{targetStage.assigned_emp_name}</strong> • </span>
              ) : (Array.isArray(targetStage.authorized_roles) && targetStage.authorized_roles.length > 0) ? (
                <span>Roles: <strong className="text-sky-500">{targetStage.authorized_roles.join(', ')}</strong> • </span>
              ) : (
                <span>Dept / Access: <strong className="text-ink">{targetStage.department || 'Open / Matrix'}</strong> • </span>
              )}
              Target TAT: <strong>{targetStage.tat_hours} Hours</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1 rounded-lg hover:bg-raised transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Body */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          <div className="px-6 py-5 overflow-y-auto flex-1 flex flex-col gap-4">
            {errorMsg && (
              <div className="px-3.5 py-2.5 bg-red-500/10 border border-solid border-red-500/40 rounded-lg text-red-500 text-[0.82rem] flex items-center gap-1.5">
                <AlertTriangle size={15} />
                {errorMsg}
              </div>
            )}

            {/* SLA & TAT Status Banner */}
            {slaInfo && (
              <div className={`rounded-[10px] px-4 py-3 flex justify-between items-center flex-wrap gap-2 border border-solid ${
                slaInfo.isBreached ? 'bg-red-500/10 border-red-500/50' : 'bg-emerald-500/10 border-emerald-500/50'
              }`}>
                <div className="flex items-center gap-2">
                  <Clock size={16} className={slaInfo.isBreached ? 'text-red-500' : 'text-emerald-500'} />
                  <div>
                    <div className="text-[0.8rem] font-bold text-ink tabular-nums">
                      Planned TAT Deadline (IST): {slaInfo.plannedFormatted}
                    </div>
                    <div className="text-[0.74rem] text-muted tabular-nums">
                      Target TAT: {targetStage.tat_hours} Hours from previous stage handover
                    </div>
                  </div>
                </div>

                <div>
                  <span className={`text-[0.74rem] font-extrabold px-2.5 py-1 rounded-md text-white tabular-nums ${
                    slaInfo.isBreached ? 'bg-red-500' : 'bg-emerald-500'
                  }`}>
                    {slaInfo.isBreached ? `🔴 Overdue (${slaInfo.diffHours}h)` : '🟢 On Time (Within SLA)'}
                  </span>
                </div>
              </div>
            )}

            {/* Order Reference Information Bar */}
            <div className="bg-raised rounded-lg px-4 py-3 grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-2 border border-solid border-line text-[0.8rem]">
              <div>
                <span className="text-muted text-[0.74rem]">Order #</span>
                <div className="font-extrabold text-sky-500 tabular-nums">{order.order_number}</div>
              </div>
              <div>
                <span className="text-muted text-[0.74rem]">Channel Partner</span>
                <div className="font-bold text-ink">{order.party?.firm_name || 'Direct Dealer'}</div>
              </div>
              <div>
                <span className="text-muted text-[0.74rem]">Total Units</span>
                <div className="font-bold text-ink tabular-nums">{order.total_ordered_qty || 1} Unit(s)</div>
              </div>
              <div>
                <span className="text-muted text-[0.74rem]">Order Amount</span>
                <div className="font-extrabold text-emerald-500 tabular-nums">₹{Number(order.total_amount || 0).toLocaleString('en-IN')}</div>
              </div>
            </div>

            {/* Dynamic Custom Fields Section */}
            {(targetStage.custom_fields || []).length > 0 && (
              <div>
                <label className="text-[0.82rem] font-bold text-ink mb-2 block">
                  Stage Data &amp; ERP Vouchers:
                </label>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3">
                  {(targetStage.custom_fields || []).map(f => {
                    const currentVal = customValues[f.id] ?? '';

                    return (
                      <div key={f.id} className="flex flex-col gap-1">
                        <label className="text-[0.78rem] font-semibold text-muted">
                          {f.label} {f.required && <span className="text-red-500">*</span>}
                        </label>

                        {/* Text */}
                        {f.type === 'text' && (
                          <input
                            type="text"
                            value={currentVal}
                            placeholder={f.placeholder || `Enter ${f.label}`}
                            onChange={e => handleCustomChange(f.id, e.target.value)}
                            className="crm-saas-input px-2.5 py-2 border border-solid border-line-strong text-[0.82rem]"
                          />
                        )}

                        {/* Number */}
                        {f.type === 'number' && (
                          <input
                            type="number"
                            value={currentVal}
                            placeholder={f.placeholder || '0'}
                            onChange={e => handleCustomChange(f.id, e.target.value)}
                            className="crm-saas-input px-2.5 py-2 border border-solid border-line-strong text-[0.82rem] tabular-nums"
                          />
                        )}

                        {/* Date */}
                        {f.type === 'date' && (
                          <input
                            type="date"
                            value={currentVal}
                            onChange={e => handleCustomChange(f.id, e.target.value)}
                            className="crm-saas-input px-2.5 py-2 border border-solid border-line-strong text-[0.82rem] tabular-nums"
                          />
                        )}

                        {/* Select */}
                        {f.type === 'select' && (
                          <select
                            value={currentVal}
                            onChange={e => handleCustomChange(f.id, e.target.value)}
                            className="crm-saas-input px-2.5 py-2 border border-solid border-line-strong text-[0.82rem]"
                          >
                            <option value="">-- Select {f.label} --</option>
                            {(f.options || []).map(opt => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                          </select>
                        )}

                        {/* Checkbox */}
                        {f.type === 'checkbox' && (
                          <label className="flex items-center gap-2 cursor-pointer mt-1">
                            <input
                              type="checkbox"
                              checked={!!currentVal}
                              onChange={e => handleCustomChange(f.id, e.target.checked)}
                              className="w-4 h-4 border-0 accent-accent"
                            />
                            <span className="text-[0.8rem] text-ink">
                              {f.label}
                            </span>
                          </label>
                        )}

                        {/* File upload input / URL */}
                        {f.type === 'file' && (
                          <input
                            type="text"
                            placeholder="Enter POD / Document URL or path"
                            value={currentVal}
                            onChange={e => handleCustomChange(f.id, e.target.value)}
                            className="crm-saas-input px-2.5 py-2 border border-solid border-line-strong text-[0.82rem]"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Special Policy Notice for S05 100% Payment */}
            {targetStage.id === 'S05' && customValues.is_100_percent_paid && (
              <div className="px-3.5 py-2.5 bg-emerald-500/10 border border-solid border-emerald-500/50 rounded-lg text-emerald-500 text-[0.8rem] flex items-center gap-2">
                <Sparkles size={15} className="shrink-0" />
                <span><strong>100% Full Payment Credited:</strong> The pipeline will automatically fast-track through S08 directly to S11 (Ready for Dispatch), skipping S09 &amp; S10.</span>
              </div>
            )}

            {/* Final Lot Info for Child Orders (Disables Re-Splitting) */}
            {isChildOrder && (targetStage.id === 'S07' || targetStage.id === 'S12') && (
              <div className="bg-amber-500/10 border border-solid border-amber-500/30 rounded-lg px-4 py-3 flex items-center gap-2.5 text-[0.78rem] text-amber-500">
                <Info size={16} className="shrink-0 text-amber-500" />
                <div className="tabular-nums">
                  <strong>Final Remaining Lot (Lot-B):</strong> All remaining assembly units ({order.total_ordered_qty || 1} Units) will be confirmed &amp; dispatched in full as a single final delivery. Further splitting is disabled on child orders.
                </div>
              </div>
            )}

            {/* Partial Split Lot Options (S07 and S12) */}
            {canSplitLot && (
              <div className="bg-raised border border-solid border-line rounded-lg px-4 py-3 flex flex-col gap-2">
                <label className="flex items-center gap-2 cursor-pointer text-[0.82rem] font-bold text-ink">
                  <input
                    type="checkbox"
                    checked={isPartialLot}
                    onChange={e => setIsPartialLot(e.target.checked)}
                    className="border-0 accent-accent"
                  />
                  <span>Partial Order Dispatch (Split Lot)</span>
                </label>

                {isPartialLot && (
                  <div className="flex flex-col gap-3 mt-1.5">
                    {/* Top Total Summary Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="px-3.5 py-2.5 bg-blue-500/10 border border-solid border-blue-500/25 rounded-lg">
                        <div className="text-[0.72rem] text-muted font-semibold">
                          Ready to Dispatch (Lot-A):
                        </div>
                        <div className="text-[1.15rem] font-extrabold text-blue-500 mt-0.5 tabular-nums">
                          {partialLotData.dispatched_qty} Unit(s)
                        </div>
                      </div>

                      <div className={`px-3.5 py-2.5 rounded-lg border border-solid ${
                        partialLotData.remaining_qty > 0
                          ? 'bg-amber-500/10 border-amber-500/25'
                          : 'bg-emerald-500/10 border-emerald-500/25'
                      }`}>
                        <div className="text-[0.72rem] text-muted font-semibold">
                          Remaining in Assembly (Lot-B):
                        </div>
                        <div className={`text-[1.15rem] font-extrabold mt-0.5 tabular-nums ${
                          partialLotData.remaining_qty > 0 ? 'text-amber-500' : 'text-emerald-500'
                        }`}>
                          {partialLotData.remaining_qty} Unit(s)
                        </div>
                      </div>
                    </div>

                    {/* Product-Wise Dispatch Allocation Table */}
                    <div className="border border-solid border-line rounded-lg overflow-x-auto bg-surface">
                      <div className="min-w-[580px]">
                        {/* Table Header */}
                        <div className="grid grid-cols-[minmax(240px,1fr)_85px_125px_150px] gap-2 px-3 py-2 bg-raised text-[0.72rem] font-bold text-muted uppercase tracking-wider">
                          <div>Product Name</div>
                          <div className="text-center">Ordered</div>
                          <div className="text-center">Ready (Lot-A)</div>
                          <div className="text-center">Remaining (Lot-B)</div>
                        </div>

                        {/* Product Rows */}
                        <div className="flex flex-col">
                          {productAllocations.map((item, idx) => (
                            <div
                              key={idx}
                              className={`grid grid-cols-[minmax(240px,1fr)_85px_125px_150px] gap-2 items-center px-3 py-2.5 ${
                                idx > 0 ? 'border-0 border-t border-solid border-line' : ''
                              }`}
                            >
                              {/* Product Name */}
                              <div className="text-[0.84rem] font-semibold text-ink break-words leading-snug">
                                {item.product}
                              </div>

                              {/* Ordered Qty */}
                              <div className="text-center text-[0.86rem] font-bold text-muted tabular-nums">
                                {item.ordered_qty}
                              </div>

                              {/* Ready to Dispatch Input (Lot-A) */}
                              <div className="flex justify-center">
                                <input
                                  type="number"
                                  min="0"
                                  max={item.ordered_qty}
                                  value={item.ready_qty}
                                  onChange={e => handleProductAllocChange(idx, e.target.value)}
                                  className="crm-saas-input w-[85px] px-2 py-1.5 border border-solid border-accent text-[0.86rem] font-bold text-center tabular-nums"
                                />
                              </div>

                              {/* Remaining in Assembly (Lot-B) */}
                              <div className="text-center">
                                {item.remaining_qty === 0 ? (
                                  <span className="text-[0.74rem] font-bold text-emerald-500 bg-emerald-500/15 px-2 py-0.5 rounded-full border border-solid border-emerald-500/30 whitespace-nowrap tabular-nums">
                                    Full Ready (0)
                                  </span>
                                ) : (
                                  <span className="text-[0.74rem] font-bold text-amber-500 bg-amber-500/15 px-2 py-0.5 rounded-full border border-solid border-amber-500/30 whitespace-nowrap tabular-nums">
                                    {item.remaining_qty} in Assembly
                                  </span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Note Textarea */}
            <div>
              <label className="text-[0.78rem] font-semibold text-muted block mb-1">
                Action Note / Verification Remark
              </label>
              <textarea
                value={note}
                onChange={e => setNote(e.target.value)}
                rows={2}
                placeholder="Enter stage completion remarks..."
                className="crm-saas-input w-full p-2 border border-solid border-line-strong text-[0.82rem] resize-y"
              />
            </div>
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-0 border-t border-solid border-line flex justify-end gap-3 bg-surface">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="crm-saas-btn-secondary border border-solid border-line-strong px-4 py-2 text-[0.84rem] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className={`border-0 rounded-xl px-5 py-2 text-white text-[0.84rem] font-bold flex items-center gap-1.5 transition-opacity ${saving ? 'cursor-not-allowed opacity-70' : 'cursor-pointer hover:opacity-95'}`}
              style={{
                background: targetStage.color || '#2563eb'
              }}
            >
              <CheckCircle2 size={15} />
              {saving ? 'Confirming Stage...' : `Confirm: ${targetStage.name} (${targetStage.id})`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
