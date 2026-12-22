'use client';

import React, { useState, useMemo, useCallback } from 'react';
import {
  X, Clock, CheckCircle2, AlertTriangle, User, Calendar, ShieldCheck,
  Truck, FileText, IndianRupee, Layers, Check, ArrowRight, Table,
  ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Edit3, Ban, Package, Info
} from 'lucide-react';
import WorkspaceDataTable from '@/components/common/WorkspaceDataTable';
import StandardTablePagination from '@/components/common/StandardTablePagination';

// Format ISO date string to readable Indian Standard Time (+05:30)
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
    return isoDate;
  }
}

// Calculate human elapsed hours/days
function formatDuration(ms) {
  if (!ms || ms <= 0) return '0 hrs';
  const hours = Math.round(ms / (1000 * 60 * 60));
  if (hours < 24) return `${hours} hr(s)`;
  const days = (hours / 24).toFixed(1);
  return `${days} day(s)`;
}

// Format high-precision duration (mins/hours/days)
function formatExactDuration(ms) {
  if (!ms || ms <= 0) return '0 mins';
  const totalMins = Math.round(ms / (1000 * 60));
  if (totalMins < 60) return `${totalMins} min(s)`;
  const hours = Math.floor(totalMins / 60);
  const remMins = totalMins % 60;
  if (hours < 24) {
    return remMins > 0 ? `${hours}h ${remMins}m` : `${hours} hr(s)`;
  }
  const days = (hours / 24).toFixed(1);
  return `${days}d (${hours}h)`;
}

// Default master stages metadata fallback
const STAGE_METADATA_FALLBACK = {
  S01: { name: 'Order Confirmation', dept: 'Sales Desk', tat: 4, color: '#3b82f6' },
  S02: { name: 'PI Generation', dept: 'Accounts', tat: 2, color: '#6366f1' },
  S03: { name: 'PI Shared', dept: 'Sales Coordination', tat: 2, color: '#8b5cf6' },
  S04: { name: 'Request Advance Payment', dept: 'Accounts & Sales', tat: 4, color: '#ec4899' },
  S05: { name: 'Receive Advance Payment', dept: 'Accounts Team', tat: 24, color: '#14b8a6' },
  S06: { name: 'Check Stock & Production', dept: 'Plant / Works', tat: 48, color: '#f59e0b' },
  S07: { name: 'Product Partial & Full Status', dept: 'Plant Supervisor', tat: 12, color: '#d97706' },
  S08: { name: 'Quality Check (PDI)', dept: 'Quality Assurance', tat: 8, color: '#10b981' },
  S09: { name: 'Request 70% Balance', dept: 'Accounts & Sales', tat: 4, color: '#8b5cf6' },
  S10: { name: 'Receive 70% Balance', dept: 'Accounts Team', tat: 24, color: '#059669' },
  S11: { name: 'Ready for Dispatch', dept: 'Logistics', tat: 6, color: '#0284c7' },
  S12: { name: 'Dispatch Material', dept: 'Gate & Logistics', tat: 12, color: '#ea580c' },
  S13: { name: 'Material Delivered (POD)', dept: 'Customer Support', tat: 48, color: '#15803d' }
};

export default function OrderStageHistoryModal({
  order,
  isOpen,
  onClose,
  masterStages = []
}) {
  if (!isOpen || !order) return null;

  // View state: 'TABLE' (default) or 'TIMELINE'
  const [activeView, setActiveView] = useState('TABLE');

  // Pagination state (Standard Table Pagination Rule)
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const s = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (s.defaultPageSize) return s.defaultPageSize === 'All' ? 100000 : parseInt(s.defaultPageSize, 10) || 25;
      } catch (e) {}
    }
    return 25;
  });

  const history = Array.isArray(order.stage_history) ? order.stage_history : [];

  // Master stages dictionary for lookup
  const masterStageMap = useMemo(() => {
    const map = new Map();
    if (Array.isArray(masterStages)) {
      masterStages.forEach(s => {
        if (s?.id) map.set(s.id.toUpperCase(), s);
      });
    }
    return map;
  }, [masterStages]);

  // SLA Performance Scorecard metrics
  const scorecard = useMemo(() => {
    let onTimeCount = 0;
    let delayedCount = 0;

    history.forEach(h => {
      if (h.tat_breached) {
        delayedCount++;
      } else {
        onTimeCount++;
      }
    });

    const createdTime = order.created_at ? new Date(order.created_at).getTime() : Date.now();
    const lastTime = history.length > 0 && history[history.length - 1].actual_timestamp
      ? new Date(history[history.length - 1].actual_timestamp).getTime()
      : Date.now();
    const elapsedMs = Math.max(0, lastTime - createdTime);

    return {
      totalCompleted: history.length + 1, // Including S00 Order Punch
      onTimeCount: onTimeCount + 1, // S00 punch is always baseline on-time
      delayedCount,
      elapsedFormatted: formatDuration(elapsedMs)
    };
  }, [order, history]);

  // Construct comprehensive chronological audit events (S00 Punch + Revisions + Stages + Splits)
  const allAuditRows = useMemo(() => {
    const rows = [];
    const createdDate = order.created_at ? new Date(order.created_at) : new Date();
    const createdMs = createdDate.getTime();
    const createdIso = createdDate.toISOString();

    // 1. Step 0: Order Booked & Punched into Pipeline
    rows.push({
      id: 'row_s00_booked',
      stage_id: 'STAGE S00',
      stage_code: 'S00',
      stage_name: 'Order Booked & Punched into Pipeline',
      department: 'Sales Desk',
      action_by: order.assigned_caller_name || order.created_by || 'Sales / Order Desk',
      planned_timestamp: createdIso,
      actual_timestamp: createdIso,
      tat_hours: 0,
      time_taken_ms: 0,
      time_taken_formatted: 'Baseline (0m)',
      tat_breached: false,
      delay_diff_ms: 0,
      badge_type: 'PUNCH',
      badge_color: '#2563eb',
      notes: `Initial sales order punched with ${order.total_ordered_qty || 1} unit(s) totaling ₹${Number(order.total_amount || 0).toLocaleString('en-IN')}.`,
      custom_fields_data: {},
      product_allocations: [],
      previous_items: null,
      previous_amount: null,
      new_amount: order.total_amount || 0,
      initial_units: order.total_ordered_qty || 1
    });

    // 2. Subsequent Historical Events
    let prevActualMs = createdMs;

    history.forEach((entry, idx) => {
      const rawStageId = (entry.stage_id || `STEP_${idx + 1}`).toUpperCase();
      const masterInfo = masterStageMap.get(rawStageId) || STAGE_METADATA_FALLBACK[rawStageId] || {};

      const stageName = entry.stage_name || masterInfo.name || rawStageId;
      const dept = entry.department || masterInfo.department || 'Operations';
      const tatHours = Number(entry.tat_hours) || masterInfo.tat_hours || 2;

      const actualIso = entry.actual_timestamp || entry.created_at || new Date().toISOString();
      const actualMs = new Date(actualIso).getTime();

      // Duration taken for this stage action
      const timeTakenMs = Math.max(0, actualMs - prevActualMs);

      // Planned target deadline
      let plannedMs = entry.planned_timestamp ? new Date(entry.planned_timestamp).getTime() : null;
      if (!plannedMs) {
        plannedMs = prevActualMs + (tatHours * 3600 * 1000);
      }
      const plannedIso = new Date(plannedMs).toISOString();

      // Delayed SLA inspection
      const isDelayed = entry.tat_breached === true || (actualMs > plannedMs);
      const delayDiffMs = isDelayed ? Math.max(0, actualMs - plannedMs) : 0;

      // Update pointer for next chronological event
      prevActualMs = actualMs;

      // Categorize event type
      let badgeType = 'STAGE';
      let badgeColor = masterInfo.color || '#3b82f6';

      if (rawStageId.includes('REVISION') || stageName.toLowerCase().includes('revision')) {
        badgeType = 'REVISION';
        badgeColor = '#8b5cf6';
      } else if (rawStageId.includes('PARTIAL') || rawStageId.includes('SPLIT') || entry.lot_no) {
        badgeType = 'PARTIAL_LOT';
        badgeColor = '#d97706';
      } else if (rawStageId === 'CANCELLED' || stageName.toLowerCase().includes('cancel')) {
        badgeType = 'CANCEL';
        badgeColor = '#ef4444';
      }

      rows.push({
        id: `row_hist_${idx}_${rawStageId}`,
        stage_id: rawStageId,
        stage_code: rawStageId,
        stage_name: stageName,
        department: dept,
        action_by: entry.action_by || 'User',
        planned_timestamp: plannedIso,
        actual_timestamp: actualIso,
        tat_hours: tatHours,
        time_taken_ms: timeTakenMs,
        time_taken_formatted: formatExactDuration(timeTakenMs),
        tat_breached: isDelayed,
        delay_diff_ms: delayDiffMs,
        badge_type: badgeType,
        badge_color: badgeColor,
        notes: entry.notes || '',
        custom_fields_data: entry.custom_fields_data || {},
        product_allocations: entry.product_allocations || [],
        previous_items: entry.previous_items || null,
        previous_amount: entry.previous_amount || null,
        new_amount: entry.new_amount || null,
        lot_no: entry.lot_no || null,
        dispatched_qty: entry.dispatched_qty || null,
        remaining_qty: entry.remaining_qty || null,
        transporter_name: entry.transporter_name || '',
        lr_number: entry.lr_number || '',
        vehicle_number: entry.vehicle_number || ''
      });
    });

    return rows;
  }, [order, history, masterStageMap]);

  // Identify completed stage IDs
  const completedStageIds = useMemo(() => {
    return new Set(allAuditRows.map(r => r.stage_code.toUpperCase()));
  }, [allAuditRows]);

  // Pending upcoming stages from master stages list
  const pendingStages = useMemo(() => {
    if (!Array.isArray(masterStages) || masterStages.length === 0) return [];
    return masterStages.filter(s => !completedStageIds.has(s.id.toUpperCase()) && !s.is_cancelled);
  }, [masterStages, completedStageIds]);


  // Pagination calculation
  const totalRecords = allAuditRows.length;
  const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const fromRecord = totalRecords === 0 ? 0 : (safeCurrentPage - 1) * pageSize + 1;
  const toRecord = Math.min(safeCurrentPage * pageSize, totalRecords);

  const paginatedRows = useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return allAuditRows.slice(start, start + pageSize);
  }, [allAuditRows, safeCurrentPage, pageSize]);

  const handlePageChange = useCallback((newPage) => {
    setCurrentPage(Math.max(1, Math.min(newPage, totalPages)));
  }, [totalPages]);

  const handlePageSizeChange = useCallback((newSize) => {
    setPageSize(Number(newSize) || 25);
    setCurrentPage(1);
  }, []);

  return (
    <div className="crm-saas-modal-backdrop z-[1150]">
      <div className="crm-saas-modal w-[96%] max-w-[1200px] max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-0 border-b border-solid border-line flex justify-between items-center bg-surface flex-wrap gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="text-[0.74rem] font-extrabold px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-500 border border-solid border-sky-500/30">
                AUDIT MATRIX
              </span>
              <h3 className="m-0 text-[1.22rem] font-extrabold text-ink tabular-nums">
                Order Pipeline History — {order.order_number}
              </h3>
            </div>
            <p className="m-0 mt-1 text-[0.82rem] text-muted tabular-nums">
              Channel Partner: <strong className="text-ink">{order.party?.firm_name || 'Channel Partner'}</strong>
              {' '}• Ordered: <strong>{order.total_ordered_qty || 1} Unit(s)</strong>
              {' '}• Amount: <strong className="text-emerald-500">₹{Number(order.total_amount || 0).toLocaleString('en-IN')}</strong>
            </p>
          </div>

          <div className="flex items-center gap-3">
            {/* View Mode Switcher */}
            <div className="crm-saas-pill-track">
              <button
                type="button"
                onClick={() => { setActiveView('TABLE'); setCurrentPage(1); }}
                className={`px-3 py-1.5 rounded-lg border-0 text-[0.78rem] cursor-pointer inline-flex items-center gap-1.5 transition-all ${
                  activeView === 'TABLE'
                    ? 'bg-surface text-accent font-extrabold shadow-xs'
                    : 'bg-transparent text-muted hover:text-ink font-semibold'
                }`}
              >
                <Table size={14} />
                Table Matrix View
              </button>

              <button
                type="button"
                onClick={() => setActiveView('TIMELINE')}
                className={`px-3 py-1.5 rounded-lg border-0 text-[0.78rem] cursor-pointer inline-flex items-center gap-1.5 transition-all ${
                  activeView === 'TIMELINE'
                    ? 'bg-surface text-accent font-extrabold shadow-xs'
                    : 'bg-transparent text-muted hover:text-ink font-semibold'
                }`}
              >
                <Clock size={14} />
                Stepper Timeline View
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1.5 flex rounded-lg hover:bg-raised transition-colors"
              title="Close Audit View"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="px-6 py-5 overflow-y-auto flex-1 flex flex-col gap-5">
          {/* SLA Performance Scorecard */}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3">
            <div className="px-4 py-3 bg-raised border border-solid border-line rounded-[10px]">
              <div className="text-[0.72rem] text-muted font-semibold">Total Audit Actions</div>
              <div className="text-[1.25rem] font-extrabold text-ink mt-0.5 tabular-nums">
                {scorecard.totalCompleted} Event(s)
              </div>
            </div>

            <div className="px-4 py-3 bg-emerald-500/10 border border-solid border-emerald-500/25 rounded-[10px]">
              <div className="text-[0.72rem] text-emerald-500 font-semibold">SLA On-Time (Within TAT)</div>
              <div className="text-[1.25rem] font-extrabold text-emerald-500 mt-0.5 tabular-nums">
                {scorecard.onTimeCount} Stages (On-Time)
              </div>
            </div>

            <div className={`px-4 py-3 rounded-[10px] border border-solid ${
              scorecard.delayedCount > 0 ? 'bg-red-500/10 border-red-500/25' : 'bg-raised border-line'
            }`}>
              <div className={`text-[0.72rem] font-semibold ${scorecard.delayedCount > 0 ? 'text-red-500' : 'text-muted'}`}>
                SLA Breached / Delayed
              </div>
              <div className={`text-[1.25rem] font-extrabold mt-0.5 tabular-nums ${scorecard.delayedCount > 0 ? 'text-red-500' : 'text-muted'}`}>
                {scorecard.delayedCount} Stage(s)
              </div>
            </div>

            <div className="px-4 py-3 bg-raised border border-solid border-line rounded-[10px]">
              <div className="text-[0.72rem] text-muted font-semibold">Total Elapsed Pipeline Time</div>
              <div className="text-[1.25rem] font-extrabold text-blue-500 mt-0.5 tabular-nums">
                {scorecard.elapsedFormatted}
              </div>
            </div>
          </div>

          {/* VIEW MODE 1: TABULAR AUDIT MATRIX (1-2 Page Comprehensive View) */}
          {activeView === 'TABLE' && (
            <div className="bg-surface rounded-[10px] border border-solid border-line overflow-hidden flex flex-col">
              {/* Bounded Scrollable Table Area with Sticky Header */}
              <WorkspaceDataTable id="order_stage_history_modal_cols_v1" label="Order stage history" compact
                columns={[
                  ['stage', 'Stage / Event', 210, 150],
                  ['action_by', 'Action By & Dept', 165, 120],
                  ['planned', 'Planned Target (SLA)', 175, 130],
                  ['actual', 'Actual Timestamp', 175, 130],
                  ['sla', 'SLA Duration / Status', 160, 120],
                  ['details', 'Key Details & Audit Log', 330, 200]
                ]}>
                  <tbody>
                    {paginatedRows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-12 text-center text-muted">
                          No stage history recorded for this order yet.
                        </td>
                      </tr>
                    ) : (
                      paginatedRows.map((row, rIdx) => {
                        const isEven = rIdx % 2 === 0;

                        return (
                          <tr
                            key={row.id}
                            className={`border-0 border-b border-solid border-line ${isEven ? 'bg-surface' : 'bg-raised/40'}`}
                          >
                            {/* 1. Stage / Event */}
                            <td className="px-4 py-3 align-top">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                  className="text-[0.72rem] font-extrabold px-2 py-0.5 rounded-[5px] border border-solid whitespace-nowrap tabular-nums"
                                  style={{
                                    background: `${row.badge_color}18`,
                                    color: row.badge_color,
                                    borderColor: `${row.badge_color}35`
                                  }}
                                >
                                  {row.stage_id}
                                </span>
                              </div>
                              <div className="text-[0.84rem] font-bold text-ink mt-1">
                                {row.stage_name}
                              </div>
                            </td>

                            {/* 2. Action By & Dept */}
                            <td className="px-4 py-3 align-top">
                              <div className="flex items-center gap-1.5 text-[0.8rem] font-semibold text-ink">
                                <User size={13} className="text-blue-500 shrink-0" />
                                <span>{row.action_by}</span>
                              </div>
                              <div className="text-[0.72rem] text-muted mt-0.5">
                                {row.department}
                              </div>
                            </td>

                            {/* 3. Planned Target (SLA) */}
                            <td className="px-4 py-3 align-top">
                              <div className="text-[0.8rem] font-semibold text-ink tabular-nums">
                                {formatIST(row.planned_timestamp)}
                              </div>
                              <div className="text-[0.71rem] text-muted mt-0.5 tabular-nums">
                                {row.tat_hours > 0 ? `Target TAT: ${row.tat_hours} Hours` : 'Baseline Event'}
                              </div>
                            </td>

                            {/* 4. Actual Timestamp */}
                            <td className="px-4 py-3 align-top">
                              <div className="text-[0.8rem] font-bold text-ink tabular-nums">
                                {formatIST(row.actual_timestamp)}
                              </div>
                              <div className="text-[0.71rem] text-emerald-500 mt-0.5 font-semibold">
                                📅 Recorded IST
                              </div>
                            </td>

                            {/* 5. SLA Duration / Status */}
                            <td className="px-4 py-3 align-top">
                              <div className="text-[0.78rem] font-bold text-ink tabular-nums">
                                Taken: {row.time_taken_formatted}
                              </div>

                              <div className="mt-1">
                                {row.badge_type === 'PUNCH' ? (
                                  <span className="text-[0.71rem] font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-500 border border-solid border-blue-500/25 inline-flex items-center gap-1">
                                    ⏱ Baseline
                                  </span>
                                ) : row.tat_breached ? (
                                  <span className="text-[0.71rem] font-bold px-2 py-0.5 rounded-full bg-red-500/15 text-red-500 border border-solid border-red-500/30 inline-flex items-center gap-1 tabular-nums">
                                    <AlertTriangle size={11} />
                                    Delayed (+{formatExactDuration(row.delay_diff_ms)})
                                  </span>
                                ) : (
                                  <span className="text-[0.71rem] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 border border-solid border-emerald-500/30 inline-flex items-center gap-1">
                                    <CheckCircle2 size={11} />
                                    ✓ On-Time
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* 6. Key Details & Remarks */}
                            <td className="px-4 py-3 align-top">
                              {/* Order Revision Event Details */}
                              {row.badge_type === 'REVISION' && (
                                <div className="px-2.5 py-1.5 bg-violet-500/10 rounded-md border border-solid border-violet-500/25 mb-1.5 text-[0.76rem]">
                                  <div className="font-extrabold text-violet-500 flex items-center gap-1">
                                    <Edit3 size={12} />
                                    Order Items / Value Revision:
                                  </div>
                                  {row.previous_amount && row.new_amount ? (
                                    <div className="mt-0.5 text-ink tabular-nums">
                                      Amount: <s>₹{Number(row.previous_amount).toLocaleString('en-IN')}</s> ➔ <strong className="text-emerald-500">₹{Number(row.new_amount).toLocaleString('en-IN')}</strong>
                                    </div>
                                  ) : null}
                                </div>
                              )}

                              {/* Split Lot Dispatch Details */}
                              {row.badge_type === 'PARTIAL_LOT' && (
                                <div className="px-2.5 py-1.5 bg-amber-500/10 rounded-md border border-solid border-amber-500/25 mb-1.5 text-[0.76rem]">
                                  <div className="font-extrabold text-amber-500 flex items-center gap-1 tabular-nums">
                                    <Package size={12} />
                                    Split Lot Allocation: {row.dispatched_qty || 0} Units Ready
                                  </div>
                                  {row.remaining_qty > 0 && (
                                    <div className="text-amber-500 font-semibold mt-0.5 tabular-nums">
                                      • Retained in Assembly: {row.remaining_qty} Units
                                    </div>
                                  )}
                                  {row.transporter_name && (
                                    <div className="mt-0.5 text-ink tabular-nums">
                                      Transporter: <strong>{row.transporter_name}</strong> (LR: {row.lr_number || 'N/A'})
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Product Allocations Breakdown */}
                              {Array.isArray(row.product_allocations) && row.product_allocations.length > 0 && (
                                <div className="px-2 py-1.5 bg-blue-500/10 border border-solid border-blue-500/20 rounded-md text-[0.74rem] mb-1.5">
                                  <div className="font-bold text-blue-500 mb-0.5">
                                    📦 Product Allocation:
                                  </div>
                                  {row.product_allocations.map((alloc, aidx) => (
                                    <div key={aidx} className="text-ink tabular-nums">
                                      • <strong>{alloc.product}</strong>: {alloc.ready_qty} of {alloc.ordered_qty} Ready
                                      {alloc.remaining_qty > 0 && (
                                        <span className="text-amber-500 font-semibold"> ({alloc.remaining_qty} in Assembly)</span>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}

                              {/* Custom Fields (PI No., Bank, Vehicle, LR, etc.) */}
                              {row.custom_fields_data && Object.keys(row.custom_fields_data).length > 0 && (
                                <div className="flex flex-wrap gap-1 mb-1.5">
                                  {Object.entries(row.custom_fields_data).map(([k, v]) => {
                                    if (v === null || v === undefined || v === '') return null;
                                    return (
                                      <span
                                        key={k}
                                        className="text-[0.7rem] px-1.5 py-0.5 rounded bg-raised text-muted border border-solid border-line tabular-nums"
                                      >
                                        <strong className="capitalize text-ink">
                                          {k.replace(/_/g, ' ')}:
                                        </strong>{' '}
                                        {typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)}
                                      </span>
                                    );
                                  })}
                                </div>
                              )}

                              {/* User Notes / Remarks */}
                              {row.notes && (
                                <div className="text-[0.76rem] text-muted italic leading-snug">
                                  &quot;{row.notes}&quot;
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
              </WorkspaceDataTable>

              {/* Standard Table Pagination Footer (CRM Unified Standard) */}
              <StandardTablePagination
                currentPage={safeCurrentPage}
                totalRecords={totalRecords}
                pageSize={pageSize === 'All' ? 100000 : Number(pageSize)}
                onPageChange={handlePageChange}
                onPageSizeChange={handlePageSizeChange}
                style={{ borderRadius: '0 0 10px 10px' }}
              />
            </div>
          )}

          {/* VIEW MODE 2: STEPPER TIMELINE CARDS VIEW (Optional Alternate View) */}
          {activeView === 'TIMELINE' && (
            <div>
              <h4 className="m-0 mb-4 text-[0.88rem] font-extrabold text-ink flex items-center gap-1.5">
                <Clock size={16} className="text-blue-500" />
                Chronological Audit Trail (Cards View):
              </h4>

              <div className="relative pl-7">
                {/* Vertical connecting line */}
                <div className="absolute top-3 bottom-3 left-[9px] w-0.5 bg-line" />

                {allAuditRows.map((entry, idx) => {
                  const isDelayed = entry.tat_breached;
                  const formattedActual = formatIST(entry.actual_timestamp);
                  const formattedPlanned = formatIST(entry.planned_timestamp);

                  return (
                    <div key={entry.id || idx} className="relative mb-5">
                      {/* Node Icon */}
                      <div className={`absolute -left-7 top-0.5 w-5 h-5 rounded-full text-white flex items-center justify-center shadow-[0_0_0_3px_var(--bg-surface)] ${
                        entry.badge_type === 'PUNCH' ? 'bg-blue-600' : (isDelayed ? 'bg-red-500' : 'bg-emerald-500')
                      }`}>
                        <Check size={11} />
                      </div>

                      {/* Step Card */}
                      <div className={`bg-raised rounded-[10px] px-4 py-3.5 shadow-xs border border-solid ${
                        isDelayed ? 'border-red-500/40' : 'border-line'
                      }`}>
                        <div className="flex justify-between items-center flex-wrap gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className="text-[0.72rem] font-extrabold px-1.5 py-0.5 rounded tabular-nums"
                              style={{
                                background: `${entry.badge_color}18`,
                                color: entry.badge_color
                              }}
                            >
                              {entry.stage_id}
                            </span>
                            <strong className="text-[0.9rem] text-ink">
                              {entry.stage_name}
                            </strong>
                          </div>

                          {/* SLA Badge */}
                          <div>
                            {entry.badge_type === 'PUNCH' ? (
                              <span className="text-[0.72rem] font-extrabold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-500 border border-solid border-blue-500/25">
                                ⏱ Baseline Event
                              </span>
                            ) : isDelayed ? (
                              <span className="text-[0.72rem] font-extrabold px-2 py-0.5 rounded-full bg-red-500/15 text-red-500 border border-solid border-red-500/25 inline-flex items-center gap-1 tabular-nums">
                                <AlertTriangle size={11} />
                                Delayed (+{formatExactDuration(entry.delay_diff_ms)})
                              </span>
                            ) : (
                              <span className="text-[0.72rem] font-extrabold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 border border-solid border-emerald-500/25 inline-flex items-center gap-1">
                                <CheckCircle2 size={11} />
                                ✓ On Time (Within SLA)
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Metadata Row: Action By + Date + Department */}
                        <div className="mt-2 flex items-center gap-4 flex-wrap text-[0.76rem] text-muted tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <User size={13} className="text-blue-500" />
                            Action By: <strong className="text-ink">{entry.action_by}</strong>
                          </span>

                          <span className="inline-flex items-center gap-1">
                            <Calendar size={13} />
                            Actual: {formattedActual}
                          </span>

                          <span className="inline-flex items-center gap-1">
                            <Clock size={12} />
                            Planned Target: {formattedPlanned}
                          </span>

                          <span className="text-blue-500 font-semibold">
                            Duration: {entry.time_taken_formatted}
                          </span>
                        </div>

                        {/* Notes / Remarks */}
                        {entry.notes && (
                          <div className="mt-2 px-2.5 py-2 bg-surface rounded-md border border-solid border-line text-[0.78rem] text-ink italic">
                            &quot;{entry.notes}&quot;
                          </div>
                        )}

                        {/* Product Allocations (Split Lot) */}
                        {Array.isArray(entry.product_allocations) && entry.product_allocations.length > 0 && (
                          <div className="mt-2 px-2.5 py-2 bg-blue-500/10 border border-solid border-blue-500/20 rounded-md text-[0.74rem]">
                            <div className="font-bold text-blue-500 mb-0.5">
                              📦 Product-Wise Split Lot Breakdown:
                            </div>
                            {entry.product_allocations.map((alloc, aidx) => (
                              <div key={aidx} className="text-ink tabular-nums">
                                • <strong>{alloc.product}</strong>: {alloc.ready_qty} of {alloc.ordered_qty} Ready to Dispatch
                                {alloc.remaining_qty > 0 && (
                                  <span className="text-amber-500 font-semibold"> ({alloc.remaining_qty} in Assembly)</span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Upcoming Stages Preview in Pipeline */}
          {pendingStages.length > 0 && (
            <div className="mt-2">
              <div className="text-[0.74rem] font-extrabold text-muted uppercase tracking-wide mb-2.5">
                Upcoming Pending Stages in Pipeline:
              </div>

              <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-2">
                {pendingStages.map((stg) => (
                  <div
                    key={stg.id}
                    className="flex items-center justify-between px-3 py-2 rounded-lg border border-dashed border-line-strong bg-raised/50 text-muted text-[0.76rem]"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[0.7rem] font-bold px-1.5 py-0.5 rounded bg-surface-subtle text-muted tabular-nums">
                        {stg.id}
                      </span>
                      <span className="font-semibold text-ink">{stg.name}</span>
                    </div>

                    <div className="text-[0.72rem] text-muted tabular-nums">
                      TAT: <strong>{stg.tat_hours || 4}h</strong> • {stg.department || 'Matrix'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-0 border-t border-solid border-line flex justify-between items-center bg-surface flex-wrap gap-2">
          <div className="text-[0.74rem] text-muted flex items-center gap-1.5">
            <Info size={13} className="text-blue-500 shrink-0" />
            <span>All timestamps and planned deadlines are strictly evaluated in Indian Standard Time (IST UTC+5:30).</span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="crm-saas-btn-primary border-0 px-5 py-2 text-[0.82rem] cursor-pointer"
          >
            Close Audit View
          </button>
        </div>
      </div>
    </div>
  );
}
