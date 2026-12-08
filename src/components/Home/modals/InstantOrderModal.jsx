'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { X, Check, Truck, Search, Plus, Trash2, Loader2, Sparkles, AlertCircle, Package } from 'lucide-react';
import { getPartyList } from '@/app/actions/partyMaster';
import { saveOrderFollowupAndRecur } from '@/app/actions/orderFulfillment';
import SearchableProductSelect from '@/components/common/SearchableProductSelect';
import { getTenantProducts } from '@/app/actions/tenantProducts';
import { PRODUCT_GROUPS } from '@/config/productCatalog';

export default function InstantOrderModal({
  isOpen,
  onClose,
  tenantId = '',
  userId = '',
  userName = 'Employee',
  userCompany = ''
}) {
  const [parties, setParties] = useState([]);
  const [loadingParties, setLoadingParties] = useState(false);
  const [partySearch, setPartySearch] = useState('');
  const [selectedParty, setSelectedParty] = useState(null);

  // Available catalog products
  const [availableProducts, setAvailableProducts] = useState([]);
  const [loadingProducts, setLoadingProducts] = useState(false);

  // Line items state
  const [items, setItems] = useState([
    { product: '', qty: 1, unit_price: '' }
  ]);
  const [billingRoute, setBillingRoute] = useState('DIRECT_COMPANY_BILLING');
  const [preferredDispatchDate, setPreferredDispatchDate] = useState(() => {
    try {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
    } catch (_e) {
      return '';
    }
  });
  const [orderNotes, setOrderNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Fetch party list and products on modal open
  useEffect(() => {
    if (!isOpen) {
      setSelectedParty(null);
      setPartySearch('');
      setErrorMsg('');
      setSuccessMsg('');
      setItems([{ product: '', qty: 1, unit_price: '' }]);
      return;
    }

    let active = true;

    // Load parties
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
        console.warn('Failed to load parties for quick order:', e);
      } finally {
        if (active) setLoadingParties(false);
      }
    }

    // Load products
    async function loadProducts() {
      setLoadingProducts(true);
      try {
        const res = await getTenantProducts(tenantId || userCompany || 'Default', 'ALL');
        const list = Array.isArray(res) ? res : (Array.isArray(res?.products) ? res.products : []);
        if (active) {
          setAvailableProducts(list.length > 0 ? list : PRODUCT_GROUPS);
        }
      } catch (_e) {
        if (active) setAvailableProducts(PRODUCT_GROUPS);
      } finally {
        if (active) setLoadingProducts(false);
      }
    }

    loadParties();
    loadProducts();
    return () => { active = false; };
  }, [isOpen, tenantId, userCompany]);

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

  const totalQty = useMemo(() => {
    return items.reduce((acc, curr) => acc + (Number(curr.qty) || 0), 0);
  }, [items]);

  const totalAmount = useMemo(() => {
    return items.reduce((acc, curr) => {
      const q = Number(curr.qty) || 0;
      const p = Number(curr.unit_price) || 0;
      return acc + (q * p);
    }, 0);
  }, [items]);

  const handleAddItem = () => {
    setItems(prev => [...prev, { product: '', qty: 1, unit_price: '' }]);
  };

  const handleRemoveItem = (index) => {
    if (items.length <= 1) return;
    setItems(prev => prev.filter((_, i) => i !== index));
  };

  const handleItemChange = (index, field, value) => {
    setItems(prev => {
      const copy = [...prev];
      copy[index] = { ...copy[index], [field]: value };
      return copy;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!selectedParty) {
      setErrorMsg('Please select a customer / channel partner.');
      return;
    }

    const validItems = items.filter(i => (i.product || '').trim().length > 0 && Number(i.qty) > 0);
    if (validItems.length === 0) {
      setErrorMsg('Please select at least one product and quantity.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await saveOrderFollowupAndRecur({
        party_id: selectedParty.id,
        call_status: 'ORDER_PLACED',
        assigned_caller_name: userName || 'Employee',
        assigned_caller_id: userId || null,
        product: validItems[0]?.product || 'Standard Product',
        qty: totalQty,
        total_amount: totalAmount,
        order_line_items: validItems,
        billing_route: billingRoute,
        preferred_dispatch_date: preferredDispatchDate || null,
        notes: orderNotes.trim() ? `[Instant Home Order] ${orderNotes.trim()}` : '[Instant Home Order]'
      }, tenantId);

      if (res?.success) {
        setSuccessMsg(`✓ Order punched successfully! Generated Order #${res.generated_order_no || 'CONFIRMED'}.`);
        setTimeout(() => {
          onClose();
        }, 1500);
      } else {
        setErrorMsg('Failed to place order: ' + (res?.error || 'Unknown error occurred'));
      }
    } catch (err) {
      setErrorMsg('Error placing order: ' + err.message);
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
      <div className="bg-surface text-ink border border-line rounded-2xl w-full max-w-[720px] max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-3 bg-gradient-to-br from-blue-600/10 to-blue-500/5 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-blue-700 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Truck size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-ink m-0 truncate">
                Instant Order Entry
              </h2>
              <p className="text-xs text-muted mt-0.5 mb-0 truncate">
                Punch a new sales order directly into the delivery pipeline (S01)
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

        {/* Content Body */}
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

          {/* 1. Party / Customer Selection */}
          <div>
            <label className="block text-[13px] font-bold text-ink mb-1.5">
              Select Channel Partner / Customer <span className="text-red-500">*</span>
            </label>
            {selectedParty ? (
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-blue-500/10 border border-blue-500/30 rounded-lg">
                <div className="min-w-0">
                  <div className="font-bold text-sm text-blue-600 dark:text-blue-400 truncate">
                    {selectedParty.firm_name}
                  </div>
                  <div className="text-xs text-muted truncate">
                    {selectedParty.party_universal_code || 'No Code'} • {selectedParty.primary_mobile || 'No Mobile'} • {selectedParty.city || 'No City'}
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
                    placeholder="Search by firm name, party code, mobile, city..."
                    className="w-full py-2.5 pr-3 pl-9 rounded-lg border border-line bg-canvas text-ink text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 transition"
                  />
                </div>
                <div className="max-h-[140px] overflow-y-auto border border-line rounded-lg mt-1.5 bg-canvas divide-y divide-line">
                  {loadingParties ? (
                    <div className="p-4 text-center text-xs text-muted flex items-center justify-center gap-1.5">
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
                        className="px-3 py-2 cursor-pointer flex items-center justify-between gap-2 text-[13px] hover:bg-blue-500/10 transition"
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

          {/* 2. Order Line Items with Searchable Product Select */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[13px] font-bold text-ink">
                Products &amp; Quantities <span className="text-red-500">*</span>
              </label>
              <button
                type="button"
                onClick={handleAddItem}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-400 text-xs font-semibold transition cursor-pointer"
              >
                <Plus size={13} />
                <span>Add Item</span>
              </button>
            </div>

            <div className="flex flex-col gap-2.5">
              {items.map((item, idx) => (
                <div key={idx} className="flex flex-wrap sm:flex-nowrap items-start gap-2">
                  <div className="flex-[3] min-w-[180px] w-full sm:w-auto">
                    <SearchableProductSelect
                      products={availableProducts}
                      value={item.product}
                      onChange={(selectedVal) => {
                        const prodName = typeof selectedVal === 'object' ? (selectedVal.name || '') : selectedVal;
                        const match = availableProducts.find(p => (p.name || '').toLowerCase() === (prodName || '').toLowerCase() || p.id === prodName);
                        handleItemChange(idx, 'product', prodName);
                        if (match && match.price != null && !item.unit_price) {
                          handleItemChange(idx, 'unit_price', match.price);
                        }
                      }}
                      placeholder="Select product from catalog..."
                      required
                    />
                  </div>
                  <input
                    type="number"
                    min="1"
                    value={item.qty}
                    onChange={(e) => handleItemChange(idx, 'qty', e.target.value)}
                    placeholder="Qty"
                    required
                    className="flex-1 min-w-[68px] px-2.5 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 tabular-nums"
                  />
                  <input
                    type="number"
                    min="0"
                    value={item.unit_price}
                    onChange={(e) => handleItemChange(idx, 'unit_price', e.target.value)}
                    placeholder="Rate ₹"
                    className="flex-[1.2] min-w-[82px] px-2.5 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 tabular-nums"
                  />
                  {items.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove line item ${idx + 1}`}
                      onClick={() => handleRemoveItem(idx)}
                      className="text-red-500 hover:bg-red-500/10 rounded-lg p-2 transition cursor-pointer shrink-0"
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-4 mt-2 text-xs font-semibold text-muted tabular-nums">
              <span>Total Qty: <strong className="text-ink">{totalQty}</strong></span>
              {totalAmount > 0 && <span>Total Amount: <strong className="text-ink">₹{totalAmount.toLocaleString('en-IN')}</strong></span>}
            </div>
          </div>

          {/* 3. Dispatch & Billing Settings */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[13px] font-semibold text-ink mb-1">
                Billing Route
              </label>
              <select
                value={billingRoute}
                onChange={(e) => setBillingRoute(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 transition"
              >
                <option value="DIRECT_COMPANY_BILLING">Direct Company Billing</option>
                <option value="DISTRIBUTOR_BILLING">Distributor Billing</option>
                <option value="DEALER_SUB_DEALER">Dealer / Sub-dealer</option>
              </select>
            </div>

            <div>
              <label className="block text-[13px] font-semibold text-ink mb-1">
                Preferred Dispatch Date
              </label>
              <input
                type="date"
                value={preferredDispatchDate}
                onChange={(e) => setPreferredDispatchDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 transition"
              />
            </div>
          </div>

          {/* 4. Notes */}
          <div>
            <label className="block text-[13px] font-semibold text-ink mb-1">
              Order Notes / Instructions (Optional)
            </label>
            <textarea
              rows={2}
              value={orderNotes}
              onChange={(e) => setOrderNotes(e.target.value)}
              placeholder="e.g. Urgent dispatch requested, specific transporter, etc."
              className="w-full px-3 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none resize-none focus:border-accent focus:ring-2 focus:ring-accent/20 transition"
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
              disabled={submitting || !selectedParty}
              className={`px-5 py-2 rounded-lg text-sm font-bold inline-flex items-center gap-2 transition ${
                selectedParty
                  ? 'bg-gradient-to-br from-blue-600 to-blue-700 hover:from-blue-500 hover:to-blue-600 text-white shadow-sm cursor-pointer'
                  : 'bg-canvas border border-line text-muted cursor-not-allowed opacity-70'
              }`}
            >
              {submitting ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>Punching Order...</span>
                </>
              ) : (
                <>
                  <Check size={16} />
                  <span>Punch Order Instantly</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
