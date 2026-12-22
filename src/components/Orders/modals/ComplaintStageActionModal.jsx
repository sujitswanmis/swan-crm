'use client';

import React, { useMemo, useState } from 'react';
import {
  X, CheckCircle2, AlertTriangle, ArrowRight, UserCheck, Wrench,
  Shield, Calendar, FileText, Camera, Upload, Star, Clock
} from 'lucide-react';
import SearchableEmployeeSelect from '@/components/common/SearchableEmployeeSelect';

export default function ComplaintStageActionModal({
  isOpen,
  onClose,
  ticket,
  targetStage,
  onSuccess,
  teamMembers = [],
  userName = 'Operations',
  userId = ''
}) {
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Action Form States
  const [formState, setFormState] = useState({
    notes: '',

    // C02 fields
    rca_root_cause: '',
    action_path: 'Field Technician Visit Required',

    // C03 fields (Technician)
    technician_type: 'IN_HOUSE', // 'IN_HOUSE' | 'EXTERNAL_VENDOR'
    technician_id: '',
    technician_name: '',
    technician_phone: '',
    vendor_firm_name: '',
    scheduled_visit_date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()),
    visit_time_slot: '11:00 AM - 02:00 PM',
    spares_to_carry: '',

    // C04 fields (Job Card)
    job_card_no: '',
    action_taken_type: 'Part Replaced Under Warranty',
    spares_consumed: '',
    job_card_photos: [],

    // C05 fields (Verification)
    verification_method: 'Customer 4-digit OTP',
    customer_otp_entered: '',
    customer_rating: 5,
    signed_slip_url: '',

    // C06 fields (Closure)
    closure_audit_remarks: '',
    warranty_claim_status: 'SETTLED_PASSED'
  });

  const serviceEngineers = useMemo(() => {
    const members = new Map();
    for (const member of Array.isArray(teamMembers) ? teamMembers : []) {
      if (!member) continue;
      const name = String(member.emp_name || member.name || '').trim();
      const email = String(member.email || member.emp_official_mail_id || member.work_email || '').trim();
      const id = String(member.user_id || member.id || email || '');
      const status = String(member.emp_status || member.status || member.module_access?.emp_status || 'Active').toLowerCase().replace(/[\s_-]/g, '');
      if (!id || !name || String(member.role || '').toLowerCase().trim() === 'customer' || member.is_approved === false ||
        member.is_active === false || ['inactive', 'terminated', 'resigned', 'trash', 'draft', 'disabled', 'suspended', 'deactivated'].includes(status)) continue;
      const code = String(member.emp_id || member.emp_code || '').trim();
      members.set(id, {
        ...member, id, name, email,
        emp_code: /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(code) ? '' : code,
        department: member.department || member.emp_department || '',
        designation: member.designation || member.emp_designation || '',
        phone: String(member.emp_mobile || member.mobile_1 || member.phone || member.mobile || '')
      });
    }
    return [...members.values()];
  }, [teamMembers]);
  const selectedEngineer = serviceEngineers.find(member => member.id === formState.technician_id);

  if (!isOpen || !ticket || !targetStage) return null;

  const handleSelectInHouseTech = (employee) => {
    const emp = serviceEngineers.find(member => member.id === employee?.id);
    setFormState(prev => ({
      ...prev,
      technician_id: emp?.id || '',
      technician_name: emp?.name || '',
      technician_phone: emp?.phone || ''
    }));
    setErrorMsg('');
  };

  const handleTechnicianTypeChange = (type) => {
    setFormState(prev => ({ ...prev, technician_type: type, technician_id: '', technician_name: '', technician_phone: '', vendor_firm_name: '' }));
    setErrorMsg('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    // Specific Stage Validations
    if (targetStage.id === 'C03') {
      if (formState.technician_type === 'IN_HOUSE' && !selectedEngineer) {
        setErrorMsg('Please select a Service Engineer from the team list.');
        return;
      }
      if (formState.technician_type === 'EXTERNAL_VENDOR' && !formState.technician_name) {
        setErrorMsg('Please enter external technician name.');
        return;
      }
    }

    if (targetStage.id === 'C04') {
      if (!formState.job_card_no.trim()) {
        setErrorMsg('Job Card / Service Slip number is required.');
        return;
      }
    }

    if (targetStage.id === 'C05') {
      if (formState.verification_method === 'Customer 4-digit OTP' && !formState.customer_otp_entered) {
        setErrorMsg('Customer OTP is required for sign-off.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (onSuccess) {
        await onSuccess({
          ticketId: ticket.id,
          targetStage,
          formState: targetStage.id === 'C03' && formState.technician_type === 'IN_HOUSE'
            ? { ...formState, technician_id: selectedEngineer.id, technician_name: selectedEngineer.name, technician_phone: selectedEngineer.phone }
            : formState,
          executedBy: userName,
          executedById: userId
        });
      }
      onClose();
    } catch (err) {
      setErrorMsg(err.message || 'Failed to advance stage.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="crm-saas-modal-backdrop z-[9999]">
      <div className="crm-saas-modal w-full max-w-[680px] max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-0 border-b border-solid border-line flex justify-between items-center bg-raised">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span
                className="text-[0.72rem] font-extrabold px-2 py-0.5 rounded tabular-nums"
                style={{
                  color: targetStage.color || '#3b82f6',
                  background: `${targetStage.color || '#3b82f6'}20`
                }}
              >
                {targetStage.id}
              </span>
              <h3 className="m-0 text-base font-extrabold text-ink">
                Advance to: {targetStage.name}
              </h3>
            </div>
            <p className="m-0 text-[0.74rem] text-muted tabular-nums">
              Ticket #{ticket.ticket_number} — {ticket.customer_name || ticket.party?.firm_name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1.5 rounded-lg hover:bg-surface transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="overflow-y-auto p-5 flex flex-col gap-4">
          {errorMsg && (
            <div className="px-3.5 py-2.5 rounded-lg bg-red-500/15 border border-solid border-red-500/30 text-red-500 text-[0.8rem] flex items-center gap-2">
              <AlertTriangle size={15} />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* STAGE C02: RCA & Path */}
          {targetStage.id === 'C02' && (
            <div className="flex flex-col gap-3">
              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Root Cause Analysis (RCA) Finding <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Gearbox bearing misalignment / Transit shock / Electrical surge"
                  value={formState.rca_root_cause}
                  onChange={e => setFormState({ ...formState, rca_root_cause: e.target.value })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem]"
                />
              </div>

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Recommended Action Path
                </label>
                <select
                  value={formState.action_path}
                  onChange={e => setFormState({ ...formState, action_path: e.target.value })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem]"
                >
                  <option value="Field Technician Visit Required">🧑‍🔧 Field Technician Visit Required (Proceed to C03)</option>
                  <option value="Replacement Part Dispatch">📦 Direct Replacement Part Dispatch (Logistics)</option>
                  <option value="Credit Note Adjustment">📑 Credit Note / Scheme Adjustment (Accounts)</option>
                  <option value="Telephonic Guidance / Resolved">📞 Telephonic Guidance Given to Partner</option>
                </select>
              </div>
            </div>
          )}

          {/* STAGE C03: Service Engineer Deputation */}
          {targetStage.id === 'C03' && (
            <div className="flex flex-col gap-3">
              <div className="flex gap-4 mb-1">
                <label className="flex items-center gap-1.5 text-[0.8rem] text-ink cursor-pointer">
                  <input
                    type="radio"
                    name="tech_type"
                    checked={formState.technician_type === 'IN_HOUSE'}
                    onChange={() => handleTechnicianTypeChange('IN_HOUSE')}
                    className="border-0 accent-accent"
                  />
                  <span>In-House Service Engineer</span>
                </label>
                <label className="flex items-center gap-1.5 text-[0.8rem] text-ink cursor-pointer">
                  <input
                    type="radio"
                    name="tech_type"
                    checked={formState.technician_type === 'EXTERNAL_VENDOR'}
                    onChange={() => handleTechnicianTypeChange('EXTERNAL_VENDOR')}
                    className="border-0 accent-accent"
                  />
                  <span>Authorized Third-Party / Local Vendor</span>
                </label>
              </div>

              {formState.technician_type === 'IN_HOUSE' ? (
                <div>
                  <div className="flex justify-between items-center gap-2 mb-1.5">
                    <label className="text-[0.74rem] font-semibold text-muted">
                      Select Service Engineer (from Team Master) <span className="text-red-500">*</span>
                    </label>
                    {selectedEngineer && (
                      <span role="status" className="inline-flex items-center gap-1 text-emerald-500 text-[0.74rem] font-bold">
                        <CheckCircle2 size={13} /> Engineer Selected
                      </span>
                    )}
                  </div>
                  <SearchableEmployeeSelect
                    employees={serviceEngineers}
                    selectedEmail={selectedEngineer?.id || ''}
                    onSelect={handleSelectInHouseTech}
                    placeholder="Search and select an active Service Engineer..."
                    disabled={submitting}
                    required
                  />
                  {selectedEngineer ? (
                    <div className="flex justify-between items-center gap-2 mt-1.5">
                      <span className="text-[0.74rem] text-muted tabular-nums">{selectedEngineer.emp_code}</span>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleSelectInHouseTech(null)}
                        aria-label="Change Service Engineer"
                        className="bg-transparent border-0 text-accent cursor-pointer text-[0.75rem] font-bold hover:underline"
                      >
                        Change
                      </button>
                    </div>
                  ) : serviceEngineers.length === 0 ? (
                    <p role="status" className="m-0 mt-1.5 text-[0.74rem] text-muted">No active team members available. Check Team Master.</p>
                  ) : null}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                      Technician Name <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Jaswinder Singh"
                      value={formState.technician_name}
                      onChange={e => setFormState({ ...formState, technician_name: e.target.value })}
                      className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem]"
                    />
                  </div>
                  <div>
                    <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                      Technician Phone
                    </label>
                    <input
                      type="tel"
                      placeholder="10-digit mobile"
                      value={formState.technician_phone}
                      onChange={e => setFormState({ ...formState, technician_phone: e.target.value })}
                      className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem] tabular-nums"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                    Scheduled Visit Date (IST) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={formState.scheduled_visit_date}
                    onChange={e => setFormState({ ...formState, scheduled_visit_date: e.target.value })}
                    className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                    Visit Time Slot Window
                  </label>
                  <select
                    value={formState.visit_time_slot}
                    onChange={e => setFormState({ ...formState, visit_time_slot: e.target.value })}
                    className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem]"
                  >
                    <option value="09:00 AM - 12:00 PM">Morning (09:00 AM - 12:00 PM)</option>
                    <option value="12:00 PM - 03:00 PM">Afternoon (12:00 PM - 03:00 PM)</option>
                    <option value="03:00 PM - 06:00 PM">Evening (03:00 PM - 06:00 PM)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Tools / Spares to Carry Checklist
                </label>
                <input
                  type="text"
                  placeholder="e.g. Seal Kit #2, Grease gun, Multi-meter"
                  value={formState.spares_to_carry}
                  onChange={e => setFormState({ ...formState, spares_to_carry: e.target.value })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem]"
                />
              </div>
            </div>
          )}

          {/* STAGE C04: Job Card Execution */}
          {targetStage.id === 'C04' && (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                    Job Card / Service Slip No <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. JC-2026-0421"
                    value={formState.job_card_no}
                    onChange={e => setFormState({ ...formState, job_card_no: e.target.value })}
                    className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                    Action Taken On-Site
                  </label>
                  <select
                    value={formState.action_taken_type}
                    onChange={e => setFormState({ ...formState, action_taken_type: e.target.value })}
                    className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem]"
                  >
                    <option value="Part Replaced Under Warranty">Part Replaced Under Warranty</option>
                    <option value="On-Site Repair & Tuning">On-Site Repair &amp; Tuning</option>
                    <option value="Calibration Done">Calibration / Pressure Reset</option>
                    <option value="Software Reflashed">Software / Sensor Reflashed</option>
                    <option value="Customer Guidance Given">Customer Guidance / Setting Rectified</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Spares Consumed (Name &amp; Qty)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Bearing #6205 (2 pcs), Gasket (1 pc)"
                  value={formState.spares_consumed}
                  onChange={e => setFormState({ ...formState, spares_consumed: e.target.value })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem]"
                />
              </div>
            </div>
          )}

          {/* STAGE C05: Customer Verification & OTP */}
          {targetStage.id === 'C05' && (
            <div className="flex flex-col gap-3">
              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Verification Method <span className="text-red-500">*</span>
                </label>
                <select
                  value={formState.verification_method}
                  onChange={e => setFormState({ ...formState, verification_method: e.target.value })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem]"
                >
                  <option value="Customer 4-digit OTP">Customer 4-digit OTP (Live Verification)</option>
                  <option value="Signed Physical Job Sheet Upload">Signed Physical Job Sheet Photo</option>
                  <option value="Telephonic Confirmation by CRM Desk">Telephonic Confirmation by CRM Desk</option>
                </select>
              </div>

              {formState.verification_method === 'Customer 4-digit OTP' && (
                <div>
                  <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                    Enter 4-Digit Customer OTP <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    required
                    placeholder="4-digit OTP"
                    value={formState.customer_otp_entered}
                    onChange={e => setFormState({ ...formState, customer_otp_entered: e.target.value.replace(/\D/g, '') })}
                    className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-base tracking-[4px] font-extrabold tabular-nums"
                  />
                  <span className="text-[0.72rem] text-emerald-500 mt-1 block tabular-nums">
                    Sent to: {ticket.customer_phone || ticket.party?.primary_mobile || 'Customer'}
                  </span>
                </div>
              )}

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Customer Satisfaction Rating
                </label>
                <div className="flex gap-2 items-center flex-wrap">
                  {[1, 2, 3, 4, 5].map(star => (
                    <button
                      type="button"
                      key={star}
                      onClick={() => setFormState({ ...formState, customer_rating: star })}
                      className={`px-2.5 py-1.5 rounded-md border border-solid cursor-pointer text-[0.8rem] font-bold tabular-nums transition-colors ${
                        formState.customer_rating >= star
                          ? 'bg-amber-500/20 border-amber-500 text-amber-500'
                          : 'bg-raised border-line text-muted hover:text-ink'
                      }`}
                    >
                      ★ {star}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* STAGE C06: Audit & Closure */}
          {targetStage.id === 'C06' && (
            <div className="flex flex-col gap-3">
              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Warranty Claim Audit Status
                </label>
                <select
                  value={formState.warranty_claim_status}
                  onChange={e => setFormState({ ...formState, warranty_claim_status: e.target.value })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem]"
                >
                  <option value="SETTLED_PASSED">Warranty Claim Passed &amp; Settled by Factory QA</option>
                  <option value="CHARGEABLE_PAID">Chargeable Repair - Customer Paid</option>
                  <option value="DISMISS_MISUSE">Claim Rejected - Customer Misuse / Non-OEM Part</option>
                </select>
              </div>

              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Final Closure Audit Remarks
                </label>
                <textarea
                  rows={2}
                  placeholder="Final audit notes, root cause verified, CAPA closed..."
                  value={formState.closure_audit_remarks}
                  onChange={e => setFormState({ ...formState, closure_audit_remarks: e.target.value })}
                  className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem] resize-y"
                />
              </div>
            </div>
          )}

          {/* General Stage Action Notes */}
          <div>
            <label className="block text-[0.74rem] font-semibold text-muted mb-1">
              Stage Transition Notes / Remarks
            </label>
            <textarea
              rows={2}
              placeholder="Enter operational notes for this stage transition..."
              value={formState.notes}
              onChange={e => setFormState({ ...formState, notes: e.target.value })}
              className="crm-saas-input w-full px-2.5 py-2 border border-solid border-line-strong text-[0.82rem] resize-y"
            />
          </div>

          {/* Footer Buttons */}
          <div className="flex justify-end gap-3 pt-3 border-0 border-t border-solid border-line">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="crm-saas-btn-secondary border border-solid border-line-strong px-4 py-2 text-[0.82rem] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`border-0 rounded-xl px-5 py-2 text-white text-[0.84rem] font-bold flex items-center gap-1.5 transition-opacity ${submitting ? 'cursor-not-allowed opacity-70' : 'cursor-pointer hover:opacity-95'}`}
              style={{
                background: `linear-gradient(135deg, ${targetStage.color || '#2563eb'} 0%, #1e40af 100%)`
              }}
            >
              {submitting ? 'Updating Stage...' : `Confirm & Move to ${targetStage.id}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
