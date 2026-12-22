'use client';

import React, { useState, useEffect } from 'react';
import { X, Plus, Trash2, IndianRupee, AlertCircle, Save, Package } from 'lucide-react';
import SearchableProductSelect from '@/components/common/SearchableProductSelect';
import { getTenantProducts } from '@/app/actions/tenantProducts';
import { PRODUCT_GROUPS } from '@/config/productCatalog';
import { reviseOrderItems } from '@/app/actions/orderFulfillment';

export default function OrderRevisionModal({
  order,
  isOpen,
  onClose,
  onSuccess,
  userName = 'Sales Desk',
  tenantId = 'TNT00002'
}) {
  const [items, setItems] = useState([]);
  const [revisionReason, setRevisionReason] = useState('');
  const [availableProducts, setAvailableProducts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Initialize line items from current order
  useEffect(() => {
    if (!order) return;
    const rawItems = Array.isArray(order.order_line_items) ? order.order_line_items : [];
    if (rawItems.length > 0) {
      setItems(rawItems.map(it => ({
        product: it.product || it.name || '',
        qty: Number(it.qty) || 1,
        rate: Number(it.rate) || (order.total_amount && order.total_ordered_qty ? Math.round(order.total_amount / order.total_ordered_qty) : 0)
      })));
    } else {
      setItems([{
        product: 'Standard Product',
        qty: Number(order.total_ordered_qty) || 1,
        rate: Number(order.total_amount) || 0
      }]);
    }
    setRevisionReason('');
    setErrorMsg('');
  }, [order]);

  // Load tenant catalog products
  useEffect(() => {
    if (!isOpen) return;
    async function loadCatalog() {
      setLoading(true);
      try {
        const res = await getTenantProducts(tenantId || 'TNT00002', 'ALL');
        const list = Array.isArray(res) ? res : (Array.isArray(res?.products) ? res.products : []);
        setAvailableProducts(list.length > 0 ? list : PRODUCT_GROUPS);
      } catch (_) {
        setAvailableProducts(PRODUCT_GROUPS);
      } finally {
        setLoading(false);
      }
    }
    loadCatalog();
  }, [isOpen, tenantId]);

  if (!isOpen || !order) return null;

  const handleItemChange = (index, field, value) => {
    const updated = [...items];
    updated[index][field] = value;
    setItems(updated);
  };

  const handleProductSelect = (index, selectedProduct) => {
    const updated = [...items];
    const prodName = typeof selectedProduct === 'string'
      ? selectedProduct
      : (selectedProduct?.name || selectedProduct?.id || '');

    // Resolve rate from selectedProduct object or availableProducts catalog lookup
    let prodPrice = null;
    if (typeof selectedProduct === 'object' && selectedProduct?.price != null && selectedProduct?.price !== '') {
      prodPrice = selectedProduct.price;
    } else {
      const match = availableProducts.find(p =>
        p.name === prodName ||
        p.id === prodName ||
        (p.sku && p.sku === prodName)
      );
      if (match && match.price != null && match.price !== '') {
        prodPrice = match.price;
      }
    }

    updated[index].product = prodName;
    if (prodPrice != null && prodPrice !== '') {
      updated[index].rate = Number(prodPrice) || 0;
    }
    setItems(updated);
  };

  const handleAddItem = () => {
    setItems(prev => [...prev, { product: '', qty: 1, rate: 0 }]);
  };

  const handleRemoveItem = (index) => {
    if (items.length <= 1) {
      alert('Order must contain at least 1 item.');
      return;
    }
    setItems(prev => prev.filter((_, idx) => idx !== index));
  };

  // Grand Total calculation
  const totalUnits = items.reduce((sum, it) => sum + (Number(it.qty) || 0), 0);
  const totalAmount = items.reduce((sum, it) => sum + ((Number(it.qty) || 0) * (Number(it.rate) || 0)), 0);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (items.some(it => !it.product || !it.product.trim())) {
      setErrorMsg('Please select a valid product name for all line items.');
      return;
    }

    setSaving(true);
    setErrorMsg('');
    try {
      const res = await reviseOrderItems(order.id, items, userName, revisionReason, tenantId);
      if (res.success) {
        if (onSuccess) onSuccess(res.order);
        onClose();
      } else {
        setErrorMsg(res.error || 'Failed to modify order items.');
      }
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="crm-saas-modal-backdrop z-[1100]">
      <div className="crm-saas-modal w-[96%] max-w-[1200px] max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-5 border-0 border-b border-solid border-line flex justify-between items-center">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[0.74rem] font-extrabold px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-500 border border-solid border-sky-500/30">
                STAGE S01
              </span>
              <h3 className="m-0 text-[1.15rem] font-extrabold text-ink tabular-nums">
                Modify Order Items — {order.order_number}
              </h3>
            </div>
            <p className="m-0 mt-1 text-[0.8rem] text-muted">
              Channel Partner: <strong className="text-ink">{order.party?.firm_name || 'Channel Partner'}</strong>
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

        {/* Body Form */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          <div className="px-6 py-5 overflow-y-auto flex-1 flex flex-col gap-4">
            {errorMsg && (
              <div className="px-3.5 py-2.5 bg-red-500/10 border border-solid border-red-500/40 rounded-lg text-red-500 text-[0.82rem] flex items-center gap-2">
                <AlertCircle size={15} />
                {errorMsg}
              </div>
            )}

            {/* Line Items List */}
            <div>
              <div className="flex justify-between items-center mb-2.5">
                <label className="text-[0.86rem] font-bold text-ink">
                  Ordered Products &amp; Quantities:
                </label>
                <button
                  type="button"
                  onClick={handleAddItem}
                  className="px-2.5 py-1.5 bg-accent/10 hover:bg-accent/20 border border-solid border-accent/40 rounded-lg text-accent text-[0.78rem] font-bold cursor-pointer flex items-center gap-1 transition-colors"
                >
                  <Plus size={13} />
                  Add Product
                </button>
              </div>

              {/* Column Titles Header */}
              <div className="grid grid-cols-[1fr_95px_135px_135px_38px] gap-2.5 px-3 py-1.5 text-[0.72rem] font-bold text-muted uppercase tracking-wider">
                <div>Product</div>
                <div className="text-center">Qty</div>
                <div className="text-right">Rate (₹)</div>
                <div className="text-right">Total (₹)</div>
                <div></div>
              </div>

              <div className="flex flex-col gap-2.5">
                {items.map((item, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-[1fr_95px_135px_135px_38px] gap-2.5 items-center bg-raised px-3 py-2.5 rounded-lg border border-solid border-line"
                  >
                    {/* Searchable Product Select */}
                    <div>
                      <SearchableProductSelect
                        products={availableProducts}
                        value={item.product}
                        onChange={(selected) => handleProductSelect(idx, selected)}
                        placeholder="Search product..."
                      />
                    </div>

                    {/* Qty */}
                    <div>
                      <input
                        type="number"
                        min="1"
                        value={item.qty}
                        onChange={e => handleItemChange(idx, 'qty', Math.max(1, Number(e.target.value) || 1))}
                        placeholder="Qty"
                        className="crm-saas-input w-full p-1.5 border border-solid border-line-strong text-[0.82rem] text-center tabular-nums"
                      />
                    </div>

                    {/* Rate */}
                    <div>
                      <input
                        type="number"
                        min="0"
                        value={item.rate}
                        onChange={e => handleItemChange(idx, 'rate', Math.max(0, Number(e.target.value) || 0))}
                        placeholder="Rate ₹"
                        className="crm-saas-input w-full p-1.5 border border-solid border-line-strong text-[0.82rem] text-right tabular-nums"
                      />
                    </div>

                    {/* Line Amount */}
                    <div className="text-right font-bold text-ink text-[0.84rem] tabular-nums">
                      ₹{((Number(item.qty) || 0) * (Number(item.rate) || 0)).toLocaleString('en-IN')}
                    </div>

                    {/* Delete Item */}
                    <div>
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(idx)}
                        className="bg-transparent border-0 text-red-500 hover:bg-red-500/10 cursor-pointer p-1 flex rounded-md transition-colors"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Totals Summary Card */}
            <div className="bg-raised rounded-lg px-4 py-3.5 flex justify-between items-center border border-solid border-line">
              <div>
                <span className="text-[0.8rem] text-muted">
                  Total Revised Units:
                </span>
                <div className="text-[1.1rem] font-extrabold text-ink tabular-nums">
                  {totalUnits} Unit(s)
                </div>
              </div>
              <div className="text-right">
                <span className="text-[0.8rem] text-muted">
                  Total Revised Amount:
                </span>
                <div className="text-[1.25rem] font-extrabold text-emerald-500 tabular-nums">
                  ₹{totalAmount.toLocaleString('en-IN')}
                </div>
              </div>
            </div>

            {/* Revision Reason / Notes */}
            <div>
              <label className="text-[0.8rem] font-semibold text-muted block mb-1">
                Modification Note / Reason
              </label>
              <textarea
                value={revisionReason}
                onChange={e => setRevisionReason(e.target.value)}
                rows={2}
                placeholder="e.g. Dealer updated order quantity after phone confirmation."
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
              className={`crm-saas-btn-primary border-0 px-5 py-2 text-[0.84rem] flex items-center gap-1.5 ${saving ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
            >
              <Save size={15} />
              {saving ? 'Saving Changes...' : 'Save & Update Items'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
