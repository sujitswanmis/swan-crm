'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { X, Check, AlertTriangle, Search, Loader2, Sparkles, AlertCircle } from 'lucide-react';
import { getPartyList } from '@/app/actions/partyMaster';
import { createComplaintTicketDirect } from '@/app/actions/orderFulfillment';

const COMPLAINT_CATEGORIES = [
  { id: 'MANUFACTURING_DEFECT', label: 'Manufacturing Defect', dept: 'QUALITY_ASSURANCE' },
  { id: 'TRANSIT_DAMAGE', label: 'Transit Damage & Breakage', dept: 'LOGISTICS_DISPATCH' },
  { id: 'SHORTAGE_PRODUCT_SPAREPART', label: 'Shortage / Missing Parts', dept: 'LOGISTICS_DISPATCH' },
  { id: 'DELIVERY_DELAY', label: 'Delivery Delay / Transporter Lag', dept: 'LOGISTICS_DISPATCH' },
  { id: 'BILLING_ISSUES', label: 'Billing / Pricing Dispute', dept: 'ACCOUNTS_BILLING' },
  { id: 'SERVICE_ISSUES', label: 'Service / Field Engineer Support', dept: 'SERVICE_SUPPORT' },
  { id: 'WARRANTY_CLAIM', label: 'Warranty Claim / Replacement', dept: 'QUALITY_ASSURANCE' }
];

export default function InstantComplaintModal({
  isOpen,
  onClose,
  tenantId = '',
  userId = '',
  userName = 'Employee'
}) {
  const [complaintType, setComplaintType] = useState('CHANNEL_PARTNER');
  const [parties, setParties] = useState([]);
  const [loadingParties, setLoadingParties] = useState(false);
  const [partySearch, setPartySearch] = useState('');
  const [selectedParty, setSelectedParty] = useState(null);

  // End customer fields
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');

  // Complaint details
  const [category, setCategory] = useState('MANUFACTURING_DEFECT');
  const [priority, setPriority] = useState('HIGH');
  const [assignedDepartment, setAssignedDepartment] = useState('QUALITY_ASSURANCE');
  const [issueDescription, setIssueDescription] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Auto-sync department when category changes
  const handleCategoryChange = (catId) => {
    setCategory(catId);
    const found = COMPLAINT_CATEGORIES.find(c => c.id === catId);
    if (found?.dept) setAssignedDepartment(found.dept);
  };

  // Fetch party list on modal open
  useEffect(() => {
    if (!isOpen) {
      setSelectedParty(null);
      setPartySearch('');
      setErrorMsg('');
      setSuccessMsg('');
      setCustomerName('');
      setCustomerPhone('');
      setIssueDescription('');
      return;
    }

    let active = true;
    async function loadParties() {
      setLoadingParties(true);
      try {
        const res = await getPartyList(tenantId, { limit: 200 });
        if (active && Array.isArray(res)) {
          setParties(res);
        } else if (active && res?.data && Array.isArray(res.data)) {
          setParties(res.data);
        }
      } catch (e) {
        console.warn('Failed to load parties for quick complaint:', e);
      } finally {
        if (active) setLoadingParties(false);
      }
    }
    loadParties();
    return () => { active = false; };
  }, [isOpen, tenantId]);

  const filteredParties = useMemo(() => {
    if (!partySearch.trim()) return parties.slice(0, 30);
    const q = partySearch.toLowerCase().trim();
    return parties.filter(p => 
      (p.firm_name || '').toLowerCase().includes(q) ||
      (p.party_universal_code || '').toLowerCase().includes(q) ||
      (p.primary_mobile || '').includes(q) ||
      (p.city || '').toLowerCase().includes(q)
    ).slice(0, 30);
  }, [parties, partySearch]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (complaintType === 'CHANNEL_PARTNER' && !selectedParty) {
      setErrorMsg('Please select a Channel Partner.');
      return;
    }
    if (complaintType === 'END_CUSTOMER' && !customerName.trim()) {
      setErrorMsg('Please enter Customer Name.');
      return;
    }
    if (!issueDescription.trim()) {
      setErrorMsg('Please enter complaint details or issue description.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await createComplaintTicketDirect({
        complaint_type: complaintType,
        party_id: selectedParty ? selectedParty.id : null,
        customer_name: complaintType === 'END_CUSTOMER' ? customerName.trim() : (selectedParty?.firm_name || ''),
        customer_phone: complaintType === 'END_CUSTOMER' ? customerPhone.trim() : (selectedParty?.primary_mobile || ''),
        complaint_source: 'DIRECT_PHONE',
        category,
        priority,
        assigned_department: assignedDepartment,
        assigned_employee_name: userName || 'Employee',
        issue_description: `[Instant Home Ticket] ${issueDescription.trim()}`
      }, tenantId);

      if (res?.success) {
        setSuccessMsg(`✓ Complaint ticket logged! Ticket #${res.ticket?.ticket_number || 'OPEN'}.`);
        setTimeout(() => {
          onClose();
        }, 1500);
      } else {
        setErrorMsg('Failed to log complaint: ' + (res?.error || 'Unknown error occurred'));
      }
    } catch (err) {
      setErrorMsg('Error creating ticket: ' + err.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-3 sm:p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="bg-surface text-ink border border-line rounded-2xl w-full max-w-[640px] max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-3 bg-gradient-to-br from-red-500/10 to-red-600/5 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-red-500 to-red-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <AlertTriangle size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-ink m-0 truncate">
                Instant Complaint Entry
              </h2>
              <p className="text-xs text-muted mt-0.5 mb-0 truncate">
                Log customer complaints &amp; dispatch issues directly into C01 ticket queue
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted hover:text-ink hover:bg-canvas transition cursor-pointer shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="overflow-y-auto p-4 sm:p-6 flex flex-col gap-5">
          {errorMsg && (
            <div className="px-4 py-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-[13px] flex items-center gap-2">
              <AlertCircle size={16} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="px-4 py-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-[13px] font-semibold flex items-center gap-2">
              <Check size={16} className="shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Type Toggle */}
          <div className="flex gap-1.5 bg-canvas border border-line p-1 rounded-lg">
            <button
              type="button"
              onClick={() => setComplaintType('CHANNEL_PARTNER')}
              className={`flex-1 py-2 px-3 rounded-md text-[13px] transition cursor-pointer ${
                complaintType === 'CHANNEL_PARTNER'
                  ? 'bg-surface shadow-xs font-bold text-red-600 dark:text-red-400'
                  : 'bg-transparent font-medium text-muted hover:text-ink'
              }`}
            >
              Channel Partner / Dealer
            </button>
            <button
              type="button"
              onClick={() => setComplaintType('END_CUSTOMER')}
              className={`flex-1 py-2 px-3 rounded-md text-[13px] transition cursor-pointer ${
                complaintType === 'END_CUSTOMER'
                  ? 'bg-surface shadow-xs font-bold text-red-600 dark:text-red-400'
                  : 'bg-transparent font-medium text-muted hover:text-ink'
              }`}
            >
              End Customer / Farmer
            </button>
          </div>

          {/* Party or End Customer Selector */}
          {complaintType === 'CHANNEL_PARTNER' ? (
            <div>
              <label className="block text-[13px] font-bold text-ink mb-1.5">
                Select Channel Partner <span className="text-red-500">*</span>
              </label>
              {selectedParty ? (
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-red-500/10 border border-red-500/30 rounded-lg">
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-red-600 dark:text-red-400 truncate">
                      {selectedParty.firm_name}
                    </div>
                    <div className="text-xs text-muted truncate">
                      {selectedParty.party_universal_code} • {selectedParty.primary_mobile || 'No Mobile'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedParty(null)}
                    className="bg-surface border border-line px-2.5 py-1 rounded-md text-xs text-muted hover:text-ink transition cursor-pointer shrink-0"
                  >
                    Change
                  </button>
                </div>
              ) : (
                <div>
                  <div className="relative">
                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                    <input
                      type="text"
                      value={partySearch}
                      onChange={(e) => setPartySearch(e.target.value)}
                      placeholder="Search channel partner..."
                      className="w-full py-2.5 pr-3 pl-9 rounded-lg border border-line bg-canvas text-ink text-sm outline-none focus:border-red-500 focus:ring-2 focus:ring-red-500/20 transition"
                    />
                  </div>
                  <div className="max-h-[130px] overflow-y-auto border border-line rounded-lg mt-1.5 bg-canvas divide-y divide-line">
                    {loadingParties ? (
                      <div className="p-3.5 text-center text-xs text-muted flex items-center justify-center gap-1.5">
                        <Loader2 size={15} className="animate-spin" />
                        <span>Loading parties...</span>
                      </div>
                    ) : filteredParties.length === 0 ? (
                      <div className="p-3.5 text-center text-xs text-muted">
                        No parties found.
                      </div>
                    ) : (
                      filteredParties.map(p => (
                        <div
                          key={p.id}
                          onClick={() => setSelectedParty(p)}
                          className="px-3 py-2 cursor-pointer flex items-center justify-between gap-2 text-[13px] hover:bg-red-500/10 transition"
                        >
                          <span className="font-semibold text-ink truncate">{p.firm_name}</span>
                          <span className="text-xs text-muted shrink-0">
                            {p.party_universal_code} • {p.city || '-'}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[13px] font-semibold text-ink mb-1">
                  Customer Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Customer / Farmer Name"
                  required
                  className="w-full px-3 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none focus:border-red-500 focus:ring-2 focus:ring-red-500/20 transition"
                />
              </div>
              <div>
                <label className="block text-[13px] font-semibold text-ink mb-1">
                  Customer Mobile Phone
                </label>
                <input
                  type="text"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="e.g. 9876543210"
                  className="w-full px-3 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none focus:border-red-500 focus:ring-2 focus:ring-red-500/20 transition"
                />
              </div>
            </div>
          )}

          {/* Category & Priority */}
          <div className="grid grid-cols-1 sm:grid-cols-[1.5fr_1fr] gap-3.5">
            <div>
              <label className="block text-[13px] font-semibold text-ink mb-1">
                Defect / Issue Category <span className="text-red-500">*</span>
              </label>
              <select
                value={category}
                onChange={(e) => handleCategoryChange(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none focus:border-red-500 focus:ring-2 focus:ring-red-500/20 transition"
              >
                {COMPLAINT_CATEGORIES.map(c => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[13px] font-semibold text-ink mb-1">
                Priority Level
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none focus:border-red-500 focus:ring-2 focus:ring-red-500/20 transition"
              >
                <option value="MEDIUM">Medium (Normal)</option>
                <option value="HIGH">High Priority</option>
                <option value="URGENT">Urgent / Critical</option>
              </select>
            </div>
          </div>

          {/* Issue Description */}
          <div>
            <label className="block text-[13px] font-semibold text-ink mb-1">
              Issue Description &amp; Symptoms <span className="text-red-500">*</span>
            </label>
            <textarea
              rows={3}
              value={issueDescription}
              onChange={(e) => setIssueDescription(e.target.value)}
              placeholder="Describe product defect, broken part, delivery shortage details..."
              required
              className="w-full px-3 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none resize-none focus:border-red-500 focus:ring-2 focus:ring-red-500/20 transition"
            />
          </div>

          {/* Modal Actions */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-line shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-lg border border-line bg-transparent text-muted hover:text-ink text-sm font-semibold transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || (complaintType === 'CHANNEL_PARTNER' && !selectedParty)}
              className={`px-5 py-2 rounded-lg text-sm font-bold inline-flex items-center gap-2 transition ${
                complaintType === 'END_CUSTOMER' || selectedParty
                  ? 'bg-gradient-to-br from-red-500 to-red-600 hover:from-red-400 hover:to-red-500 text-white shadow-sm cursor-pointer'
                  : 'bg-canvas border border-line text-muted cursor-not-allowed opacity-70'
              }`}
            >
              {submitting ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>Logging Ticket...</span>
                </>
              ) : (
                <>
                  <Check size={16} />
                  <span>Log Complaint Ticket</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
