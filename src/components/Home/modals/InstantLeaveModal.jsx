'use client';

import React, { useState, useEffect } from 'react';
import { X, Check, Loader2, AlertCircle, Calendar, Sun, Clock, FileText } from 'lucide-react';
import { applyEmployeeLeave } from '@/app/actions/attendance';

const LEAVE_TYPES = [
  { id: 'CL', label: 'Casual Leave (CL)', desc: 'Personal or urgent work' },
  { id: 'SL', label: 'Sick Leave (SL)', desc: 'Medical illness or doctor visit' },
  { id: 'EL', label: 'Earned Leave (EL)', desc: 'Planned vacation / earned days' },
  { id: 'HALF_DAY', label: 'Half Day (HD)', desc: 'First or Second half' },
  { id: 'CPL', label: 'Compensatory Off (CPL)', desc: 'Against holiday work' },
  { id: 'LWP', label: 'Leave Without Pay (LWP)', desc: 'Unpaid absence' }
];

export default function InstantLeaveModal({
  isOpen,
  onClose,
  tenantId = '',
  userId = '',
  userName = 'Employee',
  userEmail = '',
  userCompany = '',
  onApplied = null
}) {
  const getTodayIST = () => {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    } catch (_e) {
      return new Date().toISOString().slice(0, 10);
    }
  };

  const [form, setForm] = useState({
    leaveType: 'CL',
    fromDate: '',
    toDate: '',
    halfDaySession: 'FIRST_HALF',
    reason: ''
  });

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setForm({
        leaveType: 'CL',
        fromDate: getTodayIST(),
        toDate: getTodayIST(),
        halfDaySession: 'FIRST_HALF',
        reason: ''
      });
      setErrorMsg('');
      setSuccessMsg('');
      return;
    }
    setForm(prev => ({
      ...prev,
      fromDate: getTodayIST(),
      toDate: getTodayIST()
    }));
  }, [isOpen]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!form.fromDate) {
      setErrorMsg('Please select a from date.');
      return;
    }
    const toDateVal = form.leaveType === 'HALF_DAY' ? form.fromDate : (form.toDate || form.fromDate);
    if (toDateVal < form.fromDate) {
      setErrorMsg('To Date cannot be earlier than From Date.');
      return;
    }
    if (!form.reason.trim()) {
      setErrorMsg('Please provide a reason for taking leave.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await applyEmployeeLeave({
        userId,
        email: userEmail,
        empName: userName,
        tenantId: tenantId || null,
        userCompany: userCompany || '',
        leaveType: form.leaveType,
        fromDate: form.fromDate,
        toDate: toDateVal,
        halfDaySession: form.leaveType === 'HALF_DAY' ? form.halfDaySession : undefined,
        reason: form.reason.trim()
      });

      if (res?.success) {
        setSuccessMsg(res.message || 'Leave applied successfully! Awaiting HOD approval.');
        window.dispatchEvent(new CustomEvent('attendance_updated'));
        if (onApplied) onApplied(res.data);
        setTimeout(() => {
          onClose();
        }, 1400);
      } else {
        setErrorMsg(res?.error || 'Failed to submit leave application.');
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Error submitting leave application.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Apply Leave"
        className="w-full max-w-[560px] max-h-[90vh] flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl"
      >
        {/* Header */}
        <div
          className="px-4 sm:px-6 py-4 text-white flex items-center justify-between gap-2"
          style={{ background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8.5 h-8.5 rounded-lg bg-white/20 flex items-center justify-center shrink-0">
              <Calendar size={18} color="#ffffff" />
            </div>
            <div className="min-w-0">
              <h2 className="m-0 text-base font-bold text-white leading-tight">
                Apply Leave (Chhuti)
              </h2>
              <p className="m-0 text-xs text-white/85">
                Submit formal leave application directly for HOD / Manager approval
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close leave modal"
            onClick={onClose}
            disabled={submitting}
            className="bg-white/15 hover:bg-white/25 border-0 cursor-pointer text-white p-1.5 rounded-lg shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body Form */}
        <form onSubmit={handleSubmit} className="overflow-y-auto p-4 sm:p-6 flex flex-col gap-4">
          {errorMsg && (
            <div className="px-3.5 py-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-500 text-xs flex items-center gap-2 font-medium">
              <AlertCircle size={15} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="px-3.5 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 text-xs flex items-center gap-2 font-semibold">
              <Check size={16} className="shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Leave Type Grid */}
          <div>
            <label className="block text-xs font-bold text-ink mb-2">
              Select Leave Type *
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {LEAVE_TYPES.map(opt => {
                const isSelected = form.leaveType === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setForm(prev => ({ ...prev, leaveType: opt.id }))}
                    className={`px-2.5 py-2 rounded-lg cursor-pointer flex flex-col items-center gap-0.5 text-center transition-colors ${
                      isSelected
                        ? 'border-2 border-emerald-500 bg-emerald-500/12 text-emerald-600'
                        : 'border border-line bg-canvas text-ink hover:border-line-strong'
                    }`}
                  >
                    <span className="text-xs font-bold leading-snug">{opt.label}</span>
                    <span className="text-[11px] text-muted leading-tight">{opt.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Half Day Session Selector (if HALF_DAY) */}
          {form.leaveType === 'HALF_DAY' && (
            <div className="px-3.5 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30">
              <label className="block text-xs font-bold text-emerald-600 mb-1.5">
                Half Day Shift Session *
              </label>
              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-1.5 text-xs cursor-pointer text-ink font-semibold">
                  <input
                    type="radio"
                    name="halfDaySession"
                    checked={form.halfDaySession === 'FIRST_HALF'}
                    onChange={() => setForm(prev => ({ ...prev, halfDaySession: 'FIRST_HALF' }))}
                  />
                  <span>First Half (Morning)</span>
                </label>
                <label className="flex items-center gap-1.5 text-xs cursor-pointer text-ink font-semibold">
                  <input
                    type="radio"
                    name="halfDaySession"
                    checked={form.halfDaySession === 'SECOND_HALF'}
                    onChange={() => setForm(prev => ({ ...prev, halfDaySession: 'SECOND_HALF' }))}
                  />
                  <span>Second Half (Afternoon)</span>
                </label>
              </div>
            </div>
          )}

          {/* Date Range */}
          <div className={`grid gap-3 ${form.leaveType === 'HALF_DAY' ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
            <div>
              <label className="flex items-center gap-1.5 text-xs font-bold text-ink mb-1.5">
                <Calendar size={13} className="text-emerald-500" />
                <span>{form.leaveType === 'HALF_DAY' ? 'Leave Date *' : 'From Date *'}</span>
              </label>
              <input
                type="date"
                required
                value={form.fromDate}
                onChange={e => {
                  const val = e.target.value;
                  setForm(prev => ({
                    ...prev,
                    fromDate: val,
                    toDate: prev.toDate && prev.toDate < val ? val : prev.toDate
                  }));
                }}
                className="w-full px-3 py-2 rounded-lg border border-line text-sm text-ink bg-surface outline-none focus:ring-2 focus:ring-emerald-500/30"
              />
            </div>

            {form.leaveType !== 'HALF_DAY' && (
              <div>
                <label className="flex items-center gap-1.5 text-xs font-bold text-ink mb-1.5">
                  <Calendar size={13} className="text-emerald-500" />
                  <span>To Date *</span>
                </label>
                <input
                  type="date"
                  required
                  min={form.fromDate}
                  value={form.toDate || form.fromDate}
                  onChange={e => setForm(prev => ({ ...prev, toDate: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-line text-sm text-ink bg-surface outline-none focus:ring-2 focus:ring-emerald-500/30"
                />
              </div>
            )}
          </div>

          {/* Reason */}
          <div>
            <label className="block text-xs font-bold text-ink mb-1.5">
              Reason for Leave *
            </label>
            <textarea
              rows={2}
              required
              placeholder="Explain the reason for leave (e.g. Family function, unwell, urgent bank work)..."
              value={form.reason}
              onChange={e => setForm(prev => ({ ...prev, reason: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-line text-sm text-ink bg-surface outline-none resize-y focus:ring-2 focus:ring-emerald-500/30"
            />
          </div>

          {/* Footer Submit */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-line mt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-surface border border-line text-muted hover:text-ink font-semibold text-xs sm:text-sm cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`inline-flex items-center gap-1.5 px-5 py-2 rounded-lg border-0 text-white font-bold text-xs sm:text-sm shadow-sm ${
                submitting ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
              }`}
              style={{ background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)' }}
            >
              {submitting ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
              <span>{submitting ? 'Applying...' : 'Apply Leave Now'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
