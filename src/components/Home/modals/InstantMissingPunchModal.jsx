'use client';

import React, { useState, useEffect } from 'react';
import { X, Check, Loader2, AlertCircle, FileText, Calendar, Clock, AlertTriangle } from 'lucide-react';
import { applyMissingAttendance } from '@/app/actions/attendance';

const REASON_OPTIONS = [
  'Forgot to Punch In / Out',
  'Client Visit / Field Duty',
  'Technical / Biometric Issue',
  'Power / Internet Disruption',
  'Urgent Meeting / Delayed Entry',
  'Other Official Work'
];

export default function InstantMissingPunchModal({
  isOpen,
  onClose,
  tenantId = '',
  userId = '',
  userName = 'Employee',
  userEmail = '',
  onApplied = null
}) {
  const getTodayIST = () => {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    } catch (_e) {
      return new Date().toISOString().slice(0, 10);
    }
  };

  const getYesterdayIST = () => {
    try {
      const d = new Date();
      d.setDate(d.getDate() - 1);
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
    } catch (_e) {
      return '';
    }
  };

  const [form, setForm] = useState({
    attendanceDate: '',
    requestType: 'BOTH', // 'MISSED_IN' | 'MISSED_OUT' | 'BOTH'
    requestedInTime: '09:00',
    requestedOutTime: '18:30',
    reasonType: 'Forgot to Punch In / Out',
    reasonDetails: ''
  });

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setForm({
        attendanceDate: getTodayIST(),
        requestType: 'BOTH',
        requestedInTime: '09:00',
        requestedOutTime: '18:30',
        reasonType: 'Forgot to Punch In / Out',
        reasonDetails: ''
      });
      setErrorMsg('');
      setSuccessMsg('');
      return;
    }
    setForm(prev => ({ ...prev, attendanceDate: getTodayIST() }));
  }, [isOpen]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!form.attendanceDate) {
      setErrorMsg('Please select the attendance date.');
      return;
    }
    if (!form.reasonDetails.trim()) {
      setErrorMsg('Please provide remarks/explanation for the missing punch.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await applyMissingAttendance({
        email: userEmail,
        userId,
        empName: userName,
        attendanceDate: form.attendanceDate,
        requestType: form.requestType,
        requestedInTime: form.requestedInTime,
        requestedOutTime: form.requestedOutTime,
        reasonType: form.reasonType,
        reasonDetails: form.reasonDetails.trim(),
        tenantId: tenantId || undefined
      });

      if (res?.success) {
        setSuccessMsg(res.message || 'Missing punch application submitted successfully! Awaiting HOD approval.');
        window.dispatchEvent(new CustomEvent('attendance_updated'));
        if (onApplied) onApplied(res.data);
        setTimeout(() => {
          onClose();
        }, 1400);
      } else {
        setErrorMsg(res?.error || 'Failed to submit missing punch request.');
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Error submitting missing punch request.');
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
      <div className="bg-surface border border-line rounded-2xl shadow-2xl w-full max-w-[560px] max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-br from-orange-500 to-orange-600 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-white/20 flex items-center justify-center shrink-0">
              <FileText size={18} className="text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="m-0 text-base font-bold text-white truncate">
                Apply Missing Punch (Regularization)
              </h2>
              <p className="m-0 text-xs text-white/90 truncate">
                Forgot to punch? Submit missed punch request directly for HOD approval
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            disabled={submitting}
            className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white transition cursor-pointer disabled:opacity-50 shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body Form */}
        <form onSubmit={handleSubmit} className="overflow-y-auto p-4 sm:p-5 flex flex-col gap-4">
          {errorMsg && (
            <div className="px-3.5 py-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-[13px] flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="px-3.5 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-[13px] font-semibold flex items-center gap-2">
              <Check size={16} className="shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Date Selection with Quick Pills */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="text-[13px] font-bold text-ink">
                Missing Punch Date *
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setForm(prev => ({ ...prev, attendanceDate: getTodayIST() }))}
                  className={`text-[11px] px-2.5 py-0.5 rounded-full border font-semibold transition cursor-pointer ${
                    form.attendanceDate === getTodayIST()
                      ? 'bg-orange-600 border-orange-600 text-white'
                      : 'bg-canvas border-line text-muted hover:text-ink'
                  }`}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setForm(prev => ({ ...prev, attendanceDate: getYesterdayIST() }))}
                  className={`text-[11px] px-2.5 py-0.5 rounded-full border font-semibold transition cursor-pointer ${
                    form.attendanceDate === getYesterdayIST()
                      ? 'bg-orange-600 border-orange-600 text-white'
                      : 'bg-canvas border-line text-muted hover:text-ink'
                  }`}
                >
                  Yesterday
                </button>
              </div>
            </div>
            <input
              type="date"
              required
              value={form.attendanceDate}
              onChange={e => setForm(prev => ({ ...prev, attendanceDate: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 transition"
            />
          </div>

          {/* Request Type */}
          <div>
            <label className="block text-[13px] font-bold text-ink mb-1.5">
              What did you miss? *
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {[
                { id: 'MISSED_IN', label: 'Missed In-Punch', desc: 'Punch In bhool gaye' },
                { id: 'MISSED_OUT', label: 'Missed Out-Punch', desc: 'Punch Out bhool gaye' },
                { id: 'BOTH', label: 'Both In & Out', desc: 'Poora din missed' }
              ].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setForm(prev => ({ ...prev, requestType: opt.id }))}
                  className={`p-2.5 rounded-lg flex flex-col items-center gap-0.5 text-center transition cursor-pointer ${
                    form.requestType === opt.id
                      ? 'border-2 border-orange-600 bg-orange-500/10 text-orange-600 dark:text-orange-400 shadow-xs'
                      : 'border border-line bg-canvas text-ink hover:border-orange-500/40'
                  }`}
                >
                  <span className="text-[13px] font-bold">{opt.label}</span>
                  <span className="text-[11px] text-muted">{opt.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Time Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {(form.requestType === 'MISSED_IN' || form.requestType === 'BOTH') && (
              <div>
                <label className="flex items-center gap-1.5 text-[13px] font-bold text-ink mb-1.5">
                  <Clock size={13} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Actual In Time (IST) *</span>
                </label>
                <input
                  type="time"
                  required
                  value={form.requestedInTime}
                  onChange={e => setForm(prev => ({ ...prev, requestedInTime: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 transition"
                />
              </div>
            )}

            {(form.requestType === 'MISSED_OUT' || form.requestType === 'BOTH') && (
              <div>
                <label className="flex items-center gap-1.5 text-[13px] font-bold text-ink mb-1.5">
                  <Clock size={13} className="text-red-600 dark:text-red-400 shrink-0" />
                  <span>Actual Out Time (IST) *</span>
                </label>
                <input
                  type="time"
                  required
                  value={form.requestedOutTime}
                  onChange={e => setForm(prev => ({ ...prev, requestedOutTime: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 transition"
                />
              </div>
            )}
          </div>

          {/* Reason Type */}
          <div>
            <label className="block text-[13px] font-bold text-ink mb-1.5">
              Reason Category *
            </label>
            <select
              value={form.reasonType}
              onChange={e => setForm(prev => ({ ...prev, reasonType: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 transition"
            >
              {REASON_OPTIONS.map(r => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>

          {/* Reason Details / Remarks */}
          <div>
            <label className="block text-[13px] font-bold text-ink mb-1.5">
              Explanation / Remarks for HOD *
            </label>
            <textarea
              rows={2}
              required
              placeholder="Explain why punch was missed (e.g. Worked at Client site from 10am to 6pm)..."
              value={form.reasonDetails}
              onChange={e => setForm(prev => ({ ...prev, reasonDetails: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none resize-y focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 transition"
            />
          </div>

          {/* Footer Submit */}
          <div className="flex items-center justify-end gap-2.5 pt-3.5 mt-1 border-t border-line shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-lg border border-line bg-transparent text-muted hover:text-ink text-[13px] font-semibold transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-gradient-to-br from-orange-500 to-orange-600 hover:from-orange-400 hover:to-orange-500 text-white text-[13px] font-bold shadow-sm transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {submitting ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
              <span>{submitting ? 'Submitting...' : 'Submit Missing Punch'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
