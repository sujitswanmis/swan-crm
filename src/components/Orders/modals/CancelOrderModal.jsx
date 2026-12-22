'use client';

import React, { useState } from 'react';
import { X, AlertTriangle, Ban } from 'lucide-react';
import { cancelOrder } from '@/app/actions/orderFulfillment';

const CANCELLATION_REASONS = [
  'Customer / Channel Partner Requested Cancellation',
  'Commercial / Pricing Dispute',
  'Delivery Lead Time / TAT Unacceptable to Partner',
  'Duplicate Order Punched by Mistake',
  'Credit Limit / Overdue Payment Default',
  'Technical / Machine Specification Mismatch',
  'Plant Raw Material / Component Stock Shortage',
  'Other / Custom Reason'
];

export default function CancelOrderModal({
  order,
  isOpen,
  onClose,
  onSuccess,
  userName = 'Sales Desk',
  tenantId = 'TNT00002'
}) {
  const [reason, setReason] = useState(CANCELLATION_REASONS[0]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (!isOpen || !order) return null;

  const handleCancelSubmit = async (e) => {
    e.preventDefault();
    if (!reason) {
      setErrorMsg('Please select a cancellation reason.');
      return;
    }

    setSaving(true);
    setErrorMsg('');
    try {
      const res = await cancelOrder(order.id, reason, userName, notes, tenantId);
      if (res.success) {
        if (onSuccess) onSuccess(res.order);
        onClose();
      } else {
        setErrorMsg(res.error || 'Failed to cancel order.');
      }
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="crm-saas-modal-backdrop z-[1100]">
      <div className="crm-saas-modal w-full max-w-[520px] overflow-hidden border border-solid border-red-500/60 shadow-[0_20px_25px_-5px_rgba(239,68,68,0.2)]">
        {/* Header */}
        <div className="px-6 py-5 border-0 border-b border-solid border-line flex justify-between items-center bg-red-500/10">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-red-500/20 flex items-center justify-center text-red-500 shrink-0">
              <AlertTriangle size={20} />
            </div>
            <div>
              <h3 className="m-0 text-[1.1rem] font-extrabold text-red-500 tabular-nums">
                Cancel Order {order.order_number}
              </h3>
              <span className="text-[0.78rem] text-muted">
                Stage S01 — Order Confirmation
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1 rounded-lg hover:bg-raised transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Content */}
        <form onSubmit={handleCancelSubmit} className="px-6 py-5 flex flex-col gap-4">
          <p className="m-0 text-[0.84rem] text-ink leading-relaxed">
            Are you sure you want to cancel sales order <strong className="text-red-500 tabular-nums">{order.order_number}</strong> for partner <strong>{order.party?.firm_name || 'Channel Partner'}</strong>? This will halt the delivery pipeline and mark the order as Cancelled.
          </p>

          {errorMsg && (
            <div className="px-3.5 py-2.5 bg-red-500/10 border border-solid border-red-500/40 rounded-lg text-red-500 text-[0.82rem]">
              {errorMsg}
            </div>
          )}

          <div>
            <label className="text-[0.8rem] font-bold text-ink block mb-1.5">
              Cancellation Reason *
            </label>
            <select
              value={reason}
              onChange={e => setReason(e.target.value)}
              className="crm-saas-input w-full px-3 py-2 border border-solid border-line-strong text-[0.84rem]"
            >
              {CANCELLATION_REASONS.map(r => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[0.8rem] font-bold text-ink block mb-1.5">
              Detailed Explanation / Notes
            </label>
            <textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              rows={3}
              placeholder="Provide context or explanation for records..."
              className="crm-saas-input w-full px-3 py-2 border border-solid border-line-strong text-[0.84rem] resize-y"
            />
          </div>

          <div className="flex justify-end gap-3 pt-2 border-0 border-t border-solid border-line">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="crm-saas-btn-secondary border border-solid border-line-strong px-4 py-2 text-[0.84rem] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              Back
            </button>
            <button
              type="submit"
              disabled={saving}
              className={`border-0 rounded-xl px-5 py-2 bg-red-500 hover:bg-red-600 text-white text-[0.84rem] font-bold flex items-center gap-1.5 transition-colors ${saving ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
            >
              <Ban size={15} />
              {saving ? 'Cancelling...' : 'Confirm Order Cancellation'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
