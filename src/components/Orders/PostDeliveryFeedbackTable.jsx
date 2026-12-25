'use client';

import React, { useState, useMemo } from 'react';
import {
  Star, MessageSquare, CheckCircle2, AlertTriangle, RefreshCw,
  Search, Filter, ShieldAlert, Calendar, Clock, Truck, X
} from 'lucide-react';
import WorkspaceDataTable from '@/components/common/WorkspaceDataTable';
import { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import { useCRMPageSize } from '@/components/common/CRMDesignSystem';
import { savePostDeliveryFeedback } from '@/app/actions/orderFulfillment';
import MaskedPhoneDisplay from '../common/MaskedPhoneDisplay';
import { buildPartyContactEntries, extractAllPartyPhones } from '../Party/partyContactUtils';
import StandardTablePagination from '../common/StandardTablePagination';

export default function PostDeliveryFeedbackTable({
  deliveredOrders = [],
  loading = false,
  onRefresh,
  tenantId
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [feedbackStatusFilter, setFeedbackStatusFilter] = useState('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useCRMPageSize(setCurrentPage);
  const [selectedOrderForFeedback, setSelectedOrderForFeedback] = useState(null);
  const [saving, setSaving] = useState(false);
  const [feedbackSuccessMsg, setFeedbackSuccessMsg] = useState('');

  // Form State
  const [feedbackForm, setFeedbackForm] = useState({
    overall_satisfaction: 5,
    rating_delivery_time: 5,
    rating_product_quality: 5,
    rating_packaging: 5,
    rating_transporter: 5,
    has_transit_damage_shortage: false,
    damage_details: '',
    dealer_comments: '',
    repeat_order_intent: 'WITHIN_15_DAYS',
    repeat_order_expected_date: ''
  });

  const [feedbackView, setFeedbackView] = useTableViewPreference('order_feedback_table_widths');

  const openFeedbackModal = (order) => {
    setSelectedOrderForFeedback(order);
    setFeedbackSuccessMsg('');
    setFeedbackForm({
      overall_satisfaction: order.feedback?.overall_satisfaction || 5,
      rating_delivery_time: order.feedback?.rating_delivery_time || 5,
      rating_product_quality: order.feedback?.rating_product_quality || 5,
      rating_packaging: order.feedback?.rating_packaging || 5,
      rating_transporter: order.feedback?.rating_transporter || 5,
      has_transit_damage_shortage: order.feedback?.has_transit_damage_shortage || false,
      damage_details: order.feedback?.damage_details || '',
      dealer_comments: order.feedback?.dealer_comments || '',
      repeat_order_intent: order.feedback?.repeat_order_intent || 'WITHIN_15_DAYS',
      repeat_order_expected_date: order.feedback?.repeat_order_expected_date || ''
    });
  };

  const isAutoComplaintWillTrigger = useMemo(() => {
    return (Number(feedbackForm.overall_satisfaction) <= 2) || feedbackForm.has_transit_damage_shortage;
  }, [feedbackForm.overall_satisfaction, feedbackForm.has_transit_damage_shortage]);

  const handleSubmitFeedback = async (e) => {
    e.preventDefault();
    if (!selectedOrderForFeedback) return;
    setSaving(true);
    try {
      const res = await savePostDeliveryFeedback({
        order_id: selectedOrderForFeedback.id,
        order_number: selectedOrderForFeedback.order_number,
        party_id: selectedOrderForFeedback.party_id,
        ...feedbackForm
      }, tenantId);

      if (res.success) {
        setFeedbackSuccessMsg(
          res.ticket_generated
            ? '✓ Feedback recorded! High-priority Complaint Ticket automatically generated and routed to QA/Logistics.'
            : '✓ Post-delivery feedback recorded successfully!'
        );
        if (onRefresh) onRefresh();
        setTimeout(() => {
          setSelectedOrderForFeedback(null);
          setFeedbackSuccessMsg('');
        }, 1200);
      } else {
        alert('Failed to save feedback: ' + (res.error || 'Unknown error'));
      }
    } catch (err) {
      alert('Error recording feedback: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  // Filtered orders
  const filteredOrders = useMemo(() => {
    return deliveredOrders.filter(item => {
      if (feedbackStatusFilter === 'PENDING' && item.isFeedbackRecorded) return false;
      if (feedbackStatusFilter === 'RECORDED' && !item.isFeedbackRecorded) return false;

      if (!searchTerm) return true;
      const term = searchTerm.toLowerCase().trim();
      const num = (item.order_number || '').toLowerCase();
      const firm = (item.party?.firm_name || '').toLowerCase();
      const lr = (item.lr_number || '').toLowerCase();
      const phones = extractAllPartyPhones(item.party).join(' ').toLowerCase();

      return num.includes(term) || firm.includes(term) || lr.includes(term) || phones.includes(term);
    });
  }, [deliveredOrders, feedbackStatusFilter, searchTerm]);

  // Auto-reset page on filter changes
  React.useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, feedbackStatusFilter, pageSize]);

  const paginatedOrders = useMemo(() => {
    if (pageSize === 100000) return filteredOrders;
    const start = (currentPage - 1) * pageSize;
    return filteredOrders.slice(start, start + pageSize);
  }, [filteredOrders, currentPage, pageSize]);

  return (
    <div className="w-full">
      {/* Compact Filter and Search Bar (Search FIRST) */}
      <div className="crm-saas-card px-2.5 py-1.5 mb-2 flex justify-between items-center flex-wrap gap-2">
        <div className="flex items-center gap-2 flex-1 min-w-0 w-full sm:w-auto sm:min-w-[200px] sm:max-w-[360px]">
          <div className="relative w-full">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Search Delivered Order #, Dealer..."
              className="w-full py-1 pr-6 pl-7 bg-canvas border border-solid border-line rounded-lg text-ink text-xs outline-none focus:border-accent transition"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="bg-transparent border-0 absolute right-1.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink cursor-pointer p-0.5 flex items-center justify-center"
                title="Clear search"
                aria-label="Clear search"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <select
            value={feedbackStatusFilter}
            onChange={e => setFeedbackStatusFilter(e.target.value)}
            className="px-2 py-1 bg-canvas border border-solid border-line rounded-lg text-ink text-xs outline-none focus:border-accent transition"
          >
            <option value="ALL">All Delivered Orders</option>
            <option value="PENDING">Feedback Pending Call</option>
            <option value="RECORDED">Feedback Recorded</option>
          </select>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="px-2.5 py-1 bg-surface border border-solid border-line rounded-lg text-ink hover:border-accent/50 inline-flex items-center gap-1 text-xs font-semibold transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>

          <TableViewToggle view={feedbackView} onChange={setFeedbackView} style={{ marginLeft: 0 }} />
        </div>
      </div>

      {/* Table with Resizable Columns and Sticky Header */}
      <div className="crm-saas-card overflow-hidden flex flex-col">
        <WorkspaceDataTable id="order_feedback_table_widths" label="Post-delivery feedback" view={feedbackView}
          columns={[
            ['order_no', 'Order #', 160],
            ['partner', 'Channel Partner', 240],
            ['delivery_date', 'Delivery Date (IST)', 160],
            ['transporter', 'Transporter & LR', 180],
            ['feedback_score', 'Satisfaction Rating', 200],
            ['issues', 'Damage / Issues', 200],
            ['actions', 'Action', 150]
          ]}>
            <tbody>
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan="7" className="p-12 text-center text-muted">
                    No delivered orders found matching current filter.
                  </td>
                </tr>
              ) : (
                paginatedOrders.map(order => {
                  const p = order.party;
                  const contactEntries = buildPartyContactEntries(p);
                  const fb = order.feedback;

                  return (
                    <tr key={order.id} className="border-0 border-b border-solid border-line hover:bg-raised/50 transition-colors">
                      <td className="px-3 py-2">
                        <div className="font-extrabold text-sky-500 text-[0.86rem] tabular-nums">
                          {order.order_number}
                        </div>
                      </td>

                      <td className="px-3 py-2">
                        <div className="font-bold text-ink text-[0.84rem] mb-1">
                          {p?.firm_name || 'Customer'}
                        </div>
                        <div className="flex flex-col gap-1">
                          {contactEntries.length === 0 ? (
                            <span className="text-[0.72rem] text-muted">{p?.owner_name || p?.contact_person_name_1 || '-'}</span>
                          ) : (
                            contactEntries.map(entry => (
                              <div key={entry.tag} className="text-[0.72rem] text-muted flex items-center gap-1 flex-wrap leading-snug tabular-nums">
                                <span
                                  style={{ background: `${entry.color}20`, color: entry.color, borderColor: `${entry.color}40` }}
                                  className="text-[0.62rem] font-extrabold px-1 py-0.5 rounded border border-solid shrink-0 leading-none"
                                >
                                  {entry.tag}
                                </span>
                                <span className="font-semibold text-ink">{entry.name}</span>
                                {entry.phones.map(num => (
                                  <MaskedPhoneDisplay key={`${entry.tag}-${num}`} phone={num} size="sm" />
                                ))}
                              </div>
                            ))
                          )}
                        </div>
                      </td>

                      <td className="px-3 py-2 text-[0.8rem]">
                        <div className="font-bold text-emerald-500 tabular-nums">
                          {order.actual_delivery_date ? order.actual_delivery_date.slice(0, 10) : 'Delivered'}
                        </div>
                      </td>

                      <td className="px-3 py-2 text-[0.78rem]">
                        <div className="font-semibold text-ink">{order.transporter_name || 'Direct Transport'}</div>
                        <div className="text-muted tabular-nums">LR: {order.lr_number || 'N/A'}</div>
                      </td>

                      <td className="px-3 py-2">
                        {fb ? (
                          <div>
                            <div className="flex items-center gap-0.5 text-amber-400">
                              {'★'.repeat(fb.overall_satisfaction)}
                              {'☆'.repeat(5 - fb.overall_satisfaction)}
                              <span className="font-extrabold text-ink ml-1.5 text-[0.82rem] tabular-nums">
                                {fb.overall_satisfaction}/5
                              </span>
                            </div>
                            <div className="text-[0.7rem] text-muted mt-0.5 tabular-nums">
                              Del: {fb.rating_delivery_time}★ • Prod: {fb.rating_product_quality || 5}★
                            </div>
                          </div>
                        ) : (
                          <span className="inline-block text-[0.7rem] font-bold px-2 py-0.5 rounded bg-amber-500/15 text-amber-500 border border-solid border-amber-500/30">
                            Pending Feedback
                          </span>
                        )}
                      </td>

                      <td className="px-3 py-2 text-[0.78rem]">
                        {fb?.has_transit_damage_shortage ? (
                          <span className="text-red-500 font-bold">
                            ⚠️ Damage / Shortage Reported
                          </span>
                        ) : fb ? (
                          <span className="text-emerald-500 font-semibold">
                            ✓ Good Condition
                          </span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>

                      <td className="px-3 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => openFeedbackModal(order)}
                          className={`px-3.5 py-1.5 rounded-lg text-[0.78rem] font-bold cursor-pointer transition-colors ${
                            fb
                              ? 'bg-blue-500/15 border border-solid border-blue-500/50 text-blue-500 hover:bg-blue-500/25'
                              : 'border-0 bg-emerald-600 hover:bg-emerald-500 text-white'
                          }`}
                        >
                          {fb ? 'Edit Feedback' : 'Log Feedback'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
        </WorkspaceDataTable>

        {/* Standard Table Pagination Footer */}
        <StandardTablePagination
          currentPage={currentPage}
          totalRecords={filteredOrders.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
        />
      </div>

      {/* Feedback Modal */}
      {selectedOrderForFeedback && (
        <div className="crm-saas-modal-backdrop z-[9999]">
          <div className="crm-saas-modal w-full max-w-[560px] max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-5 border-0 border-b border-solid border-line flex justify-between items-center bg-emerald-500/10">
              <div className="flex items-center gap-2">
                <Star size={20} className="text-amber-400" fill="#fbbf24" />
                <h3 className="m-0 text-[1.15rem] font-extrabold text-ink">
                  Post-Delivery Satisfaction Feedback
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrderForFeedback(null)}
                className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer text-[1.2rem] p-1 rounded-lg hover:bg-raised transition-colors"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmitFeedback} className="p-6 overflow-y-auto">
              <div className="bg-raised px-4 py-3 rounded-lg border border-solid border-line mb-5">
                <div className="font-extrabold text-ink">
                  {selectedOrderForFeedback.party?.firm_name}
                </div>
                <div className="text-[0.78rem] text-muted mt-0.5 tabular-nums">
                  Order #{selectedOrderForFeedback.order_number} • Transporter: {selectedOrderForFeedback.transporter_name || 'N/A'} (LR: {selectedOrderForFeedback.lr_number || 'N/A'})
                </div>
              </div>

              {/* Star Ratings Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
                <div>
                  <label className="block text-[0.8rem] font-bold text-muted mb-1.5">
                    Overall Satisfaction *
                  </label>
                  <select
                    value={feedbackForm.overall_satisfaction}
                    onChange={e => setFeedbackForm({ ...feedbackForm, overall_satisfaction: Number(e.target.value) })}
                    className="crm-saas-input w-full px-3 py-2 border border-solid border-line-strong text-[0.88rem] font-bold"
                  >
                    <option value={5}>⭐⭐⭐⭐⭐ 5 - Excellent</option>
                    <option value={4}>⭐⭐⭐⭐ 4 - Good</option>
                    <option value={3}>⭐⭐⭐ 3 - Average</option>
                    <option value={2}>⭐⭐ 2 - Poor (Auto-Complaint)</option>
                    <option value={1}>⭐ 1 - Very Bad (Auto-Complaint)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[0.8rem] font-bold text-muted mb-1.5">
                    On-Time Delivery *
                  </label>
                  <select
                    value={feedbackForm.rating_delivery_time}
                    onChange={e => setFeedbackForm({ ...feedbackForm, rating_delivery_time: Number(e.target.value) })}
                    className="crm-saas-input w-full px-3 py-2 border border-solid border-line-strong text-[0.88rem]"
                  >
                    <option value={5}>5 Stars - On Time</option>
                    <option value={4}>4 Stars - Minor Delay</option>
                    <option value={3}>3 Stars - Moderate Delay</option>
                    <option value={2}>2 Stars - Substantial Delay</option>
                    <option value={1}>1 Star - Extreme Delay</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[0.8rem] font-bold text-muted mb-1.5">
                    Product Quality &amp; Finish
                  </label>
                  <select
                    value={feedbackForm.rating_product_quality}
                    onChange={e => setFeedbackForm({ ...feedbackForm, rating_product_quality: Number(e.target.value) })}
                    className="crm-saas-input w-full px-3 py-2 border border-solid border-line-strong text-[0.88rem]"
                  >
                    <option value={5}>5 Stars - Flawless</option>
                    <option value={4}>4 Stars - Satisfactory</option>
                    <option value={3}>3 Stars - Needs Attention</option>
                    <option value={2}>2 Stars - Defect Suspected</option>
                    <option value={1}>1 Star - Defective</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[0.8rem] font-bold text-muted mb-1.5">
                    Packaging &amp; Protection
                  </label>
                  <select
                    value={feedbackForm.rating_packaging}
                    onChange={e => setFeedbackForm({ ...feedbackForm, rating_packaging: Number(e.target.value) })}
                    className="crm-saas-input w-full px-3 py-2 border border-solid border-line-strong text-[0.88rem]"
                  >
                    <option value={5}>5 Stars - Perfect Packing</option>
                    <option value={4}>4 Stars - Good</option>
                    <option value={3}>3 Stars - Minor Scratches</option>
                    <option value={2}>2 Stars - Torn Packing</option>
                    <option value={1}>1 Star - Damaged Packing</option>
                  </select>
                </div>
              </div>

              {/* Transit Damage Checkbox */}
              <div className={`px-4 py-3 rounded-lg border border-solid mb-4 flex items-center gap-3 ${
                feedbackForm.has_transit_damage_shortage
                  ? 'bg-red-500/10 border-red-500/60'
                  : 'bg-raised border-line'
              }`}>
                <input
                  type="checkbox"
                  id="hasTransitDamage"
                  checked={feedbackForm.has_transit_damage_shortage}
                  onChange={e => setFeedbackForm({ ...feedbackForm, has_transit_damage_shortage: e.target.checked })}
                  className="w-[18px] h-[18px] cursor-pointer border-0 accent-red-500"
                />
                <label
                  htmlFor="hasTransitDamage"
                  className={`cursor-pointer text-[0.85rem] font-bold ${
                    feedbackForm.has_transit_damage_shortage ? 'text-red-500' : 'text-ink'
                  }`}
                >
                  Transit Damage or Shortage Reported by Partner
                </label>
              </div>

              {feedbackForm.has_transit_damage_shortage && (
                <div className="mb-4">
                  <label className="block text-[0.82rem] font-semibold text-red-500 mb-1.5">
                    Damage / Shortage Specifics *
                  </label>
                  <textarea
                    rows="2"
                    required
                    value={feedbackForm.damage_details}
                    onChange={e => setFeedbackForm({ ...feedbackForm, damage_details: e.target.value })}
                    placeholder="Describe specific missing parts, dented panel, broken levers, or transport shortage..."
                    className="crm-saas-input w-full px-3 py-2 border border-solid border-red-500/60 text-[0.88rem] resize-y"
                  />
                </div>
              )}

              {/* Auto Complaint Alert Banner */}
              {isAutoComplaintWillTrigger && (
                <div className="bg-red-500/15 border border-solid border-red-500/50 rounded-[10px] px-4 py-3 mb-4 flex items-center gap-2.5 text-red-500 text-[0.82rem]">
                  <ShieldAlert size={22} className="shrink-0" />
                  <div>
                    <strong>🚨 Automatic Grievance Escalation:</strong>
                    <div>Low score (≤ 2★) or transit damage will automatically generate a High-Priority Complaint Ticket assigned to Plant QA &amp; Logistics!</div>
                  </div>
                </div>
              )}

              {/* Dealer Comments */}
              <div className="mb-4">
                <label className="block text-[0.82rem] font-semibold text-muted mb-1.5">
                  Dealer Remarks &amp; Feedback Comments
                </label>
                <textarea
                  rows="2"
                  value={feedbackForm.dealer_comments}
                  onChange={e => setFeedbackForm({ ...feedbackForm, dealer_comments: e.target.value })}
                  placeholder="Dealer voice, driver behavior, compliments or suggestions..."
                  className="crm-saas-input w-full px-3 py-2 border border-solid border-line-strong text-[0.88rem] resize-y"
                />
              </div>

              {/* Repeat Order Intent */}
              <div className="bg-blue-500/10 border border-solid border-blue-500/25 rounded-lg px-4 py-3.5 mb-5">
                <label className="block text-[0.82rem] font-bold text-blue-500 mb-1.5">
                  🔁 Next Repeat Order Expected Timeframe:
                </label>
                <select
                  value={feedbackForm.repeat_order_intent}
                  onChange={e => setFeedbackForm({ ...feedbackForm, repeat_order_intent: e.target.value })}
                  className="crm-saas-input w-full px-3 py-2 border border-solid border-line-strong text-[0.85rem]"
                >
                  <option value="WITHIN_7_DAYS">⚡ Within 7 Days (Fast Turnaround)</option>
                  <option value="WITHIN_15_DAYS">📅 Within 15 Days (Fortnightly)</option>
                  <option value="NEXT_MONTH">🗓️ Next Month Cycle</option>
                  <option value="SEASONAL">🌾 Seasonal (After 2-3 Months)</option>
                  <option value="STOCK_FULL">📦 Ample Stock Currently</option>
                </select>
              </div>

              {feedbackSuccessMsg && (
                <div className="px-4 py-2.5 bg-emerald-500/15 border border-solid border-emerald-500/50 text-emerald-500 rounded-lg mb-4 text-[0.84rem] font-medium">
                  {feedbackSuccessMsg}
                </div>
              )}

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedOrderForFeedback(null)}
                  className="crm-saas-btn-secondary border border-solid border-line-strong px-5 py-2.5 text-[0.84rem] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className={`border-0 rounded-xl px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[0.84rem] transition-colors ${saving ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
                >
                  {saving ? 'Saving...' : 'Submit Satisfaction Feedback'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
