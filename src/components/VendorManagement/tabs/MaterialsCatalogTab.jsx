'use client';

import React, { useMemo, useState } from 'react';
import { Plus, Pencil, ArrowUpDown, Upload, X } from 'lucide-react';
import { saveVendorMaterial, adjustMaterialStock } from '@/app/actions/vendorManagement';
import { MATERIAL_KINDS, MATERIAL_KIND_MAP, UOM_OPTIONS, GST_RATE_OPTIONS, formatCurrencyINR } from '@/lib/vendorManagement';
import BulkImportModal from '../modals/BulkImportModal';
import styles from '../VendorManagement.module.css';

const EMPTY_FORM = {
  id: '',
  item_code: '',
  item_kind: 'RAW_MATERIAL',
  name: '',
  category: 'General',
  sub_category: '',
  specification: '',
  hsn_sac: '',
  gst_rate: 18,
  uom: 'Pcs',
  track_stock: true,
  opening_stock: 0,
  min_stock_level: 0,
  standard_rate: 0,
  preferred_vendor_id: '',
  backup_vendor_id: '',
  notes: '',
  is_active: true,
};

export default function MaterialsCatalogTab({ ws, tenantId, reload, notify }) {
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState('ALL');
  const [modal, setModal] = useState(null);
  const [stockModal, setStockModal] = useState(null);
  const [showImport, setShowImport] = useState(false);
  const [saving, setSaving] = useState(false);

  const vendorMap = useMemo(() => Object.fromEntries((ws.vendors || []).map((v) => [v.id, v])), [ws.vendors]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (ws.materials || []).filter((m) => {
      if (kindFilter !== 'ALL' && m.item_kind !== kindFilter) return false;
      if (!q) return true;
      return `${m.item_code} ${m.name} ${m.category} ${m.hsn_sac} ${m.specification}`.toLowerCase().includes(q);
    });
  }, [ws.materials, search, kindFilter]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    const res = await saveVendorMaterial(modal, tenantId);
    setSaving(false);
    if (!res?.success) return notify(res?.error || 'Save failed', 'error');
    notify(`Saved ${res.data.item_code} — ${res.data.name}`);
    setModal(null);
    await reload();
  };

  const handleStockSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    const res = await adjustMaterialStock(stockModal, tenantId);
    setSaving(false);
    if (!res?.success) return notify(res?.error || 'Stock update failed', 'error');
    notify(`Stock updated → Balance ${res.data.balance}`);
    setStockModal(null);
    await reload();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className={styles.panel}>
        <div className={styles.panelHeader}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <h3 className={styles.panelTitle}>Items & Material Master ({filtered.length})</h3>
            <input className={`${styles.input} ${styles.inputSm}`} placeholder="Search code, name, HSN..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className={`${styles.select} ${styles.inputSm}`} value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
              <option value="ALL">All Types (Goods + Services)</option>
              {MATERIAL_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
            </select>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className={styles.btn} onClick={() => setShowImport(true)}>
              <Upload size={14} /> Bulk Import (.xlsx)
            </button>
            <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setModal({ ...EMPTY_FORM })}>
              <Plus size={14} /> Add Material / Service
            </button>
          </div>
        </div>

        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Code</th>
                <th>Name / Spec</th>
                <th>Type</th>
                <th>HSN/SAC</th>
                <th>GST</th>
                <th>Stock</th>
                <th>Std / Last Rate</th>
                <th>Preferred / Backup</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={9} className={styles.emptyState}>No materials/services yet. Click “Add Material / Service” to build your catalog.</td></tr>
              ) : filtered.map((m) => {
                const kind = MATERIAL_KIND_MAP[m.item_kind] || { label: m.item_kind, isService: false };
                const isLow = m.track_stock && Number(m.min_stock_level) > 0 && Number(m.current_stock) <= Number(m.min_stock_level);
                return (
                  <tr key={m.id}>
                    <td><strong>{m.item_code}</strong></td>
                    <td>
                      <div style={{ fontWeight: 700 }}>{m.name}</div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>{m.category}{m.specification ? ` · ${m.specification}` : ''}</div>
                    </td>
                    <td><span className={styles.badge} style={{ background: kind.isService ? '#e0e7ff' : '#fef3c7', color: kind.isService ? '#3730a3' : '#92400e' }}>{kind.label}</span></td>
                    <td>{m.hsn_sac || '-'}</td>
                    <td>{m.gst_rate}%</td>
                    <td>
                      {kind.isService ? (
                        <span style={{ color: '#64748b' }}>Service</span>
                      ) : (
                        <span style={{ fontWeight: 700, color: isLow ? '#dc2626' : '#0f172a' }}>
                          {m.current_stock} {m.uom} {isLow ? '⚠️' : ''}
                        </span>
                      )}
                    </td>
                    <td>
                      <div>{formatCurrencyINR(m.standard_rate)}</div>
                      {Number(m.last_purchase_rate) > 0 && <div style={{ fontSize: 11, color: '#64748b' }}>Last: {formatCurrencyINR(m.last_purchase_rate)}</div>}
                    </td>
                    <td style={{ fontSize: 11.5 }}>
                      <div>P: {vendorMap[m.preferred_vendor_id]?.company_name || '-'}</div>
                      <div style={{ color: '#64748b' }}>B: {vendorMap[m.backup_vendor_id]?.company_name || '-'}</div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={() => setModal({ ...m, preferred_vendor_id: m.preferred_vendor_id || '', backup_vendor_id: m.backup_vendor_id || '' })}>
                          <Pencil size={12} /> Edit
                        </button>
                        {!kind.isService && (
                          <button type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={() => setStockModal({ materialId: m.id, itemLabel: `${m.item_code} — ${m.name}`, txnType: 'ADJUSTMENT_IN', qty: 1, remarks: '' })}>
                            <ArrowUpDown size={12} /> Stock
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Material Modal */}
      {modal && (
        <div className={styles.modalBackdrop} onClick={() => setModal(null)}>
          <form className={styles.modalCard} onClick={(e) => e.stopPropagation()} onSubmit={handleSave}>
            <div className={styles.modalHeader}>
              <h3 className={styles.panelTitle}>{modal.id ? 'Edit Material / Service' : 'Add Material / Service'}</h3>
              <button type="button" className={styles.btn} onClick={() => setModal(null)}><X size={14} /></button>
            </div>
            <div className={styles.modalBody}>
              <div className={styles.formGrid}>
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Type *</label>
                  <select className={styles.select} value={modal.item_kind} onChange={(e) => setModal((p) => ({ ...p, item_kind: e.target.value, track_stock: !['SERVICE', 'AMC', 'SOFTWARE'].includes(e.target.value) }))}>
                    {MATERIAL_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                  </select>
                </div>
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Item Code (auto if blank)</label>
                  <input className={styles.input} value={modal.item_code} onChange={(e) => setModal((p) => ({ ...p, item_code: e.target.value }))} placeholder="MAT-0001 / SRV-0001" />
                </div>
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Name *</label>
                  <input className={styles.input} required value={modal.name} onChange={(e) => setModal((p) => ({ ...p, name: e.target.value }))} placeholder="e.g. MS Plate 3mm / Machine AMC" />
                </div>
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Category</label>
                  <input className={styles.input} value={modal.category} onChange={(e) => setModal((p) => ({ ...p, category: e.target.value }))} />
                </div>
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>HSN / SAC Code</label>
                  <input className={styles.input} value={modal.hsn_sac} onChange={(e) => setModal((p) => ({ ...p, hsn_sac: e.target.value }))} />
                </div>
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Default GST %</label>
                  <select className={styles.select} value={modal.gst_rate} onChange={(e) => setModal((p) => ({ ...p, gst_rate: Number(e.target.value) }))}>
                    {GST_RATE_OPTIONS.map((g) => <option key={g} value={g}>{g}%</option>)}
                  </select>
                </div>
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Unit (UOM)</label>
                  <select className={styles.select} value={modal.uom} onChange={(e) => setModal((p) => ({ ...p, uom: e.target.value }))}>
                    {UOM_OPTIONS.map((u) => <option key={u} value={u}>{u}</option>)}
                  </select>
                </div>
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Standard Rate (₹)</label>
                  <input className={styles.input} type="number" step="0.01" min="0" value={modal.standard_rate} onChange={(e) => setModal((p) => ({ ...p, standard_rate: e.target.value }))} />
                </div>
                {!['SERVICE', 'AMC', 'SOFTWARE'].includes(modal.item_kind) && (
                  <>
                    {!modal.id && (
                      <div className={styles.field}>
                        <label className={styles.fieldLabel}>Opening Stock</label>
                        <input className={styles.input} type="number" step="0.001" min="0" value={modal.opening_stock} onChange={(e) => setModal((p) => ({ ...p, opening_stock: e.target.value }))} />
                      </div>
                    )}
                    <div className={styles.field}>
                      <label className={styles.fieldLabel}>Min Stock / Reorder Alert</label>
                      <input className={styles.input} type="number" step="0.001" min="0" value={modal.min_stock_level} onChange={(e) => setModal((p) => ({ ...p, min_stock_level: e.target.value }))} />
                    </div>
                  </>
                )}
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Preferred Vendor</label>
                  <select className={styles.select} value={modal.preferred_vendor_id} onChange={(e) => setModal((p) => ({ ...p, preferred_vendor_id: e.target.value }))}>
                    <option value="">-- None --</option>
                    {(ws.vendors || []).map((v) => <option key={v.id} value={v.id}>{v.vendor_code} — {v.company_name}</option>)}
                  </select>
                </div>
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Backup Vendor</label>
                  <select className={styles.select} value={modal.backup_vendor_id} onChange={(e) => setModal((p) => ({ ...p, backup_vendor_id: e.target.value }))}>
                    <option value="">-- None --</option>
                    {(ws.vendors || []).map((v) => <option key={v.id} value={v.id}>{v.vendor_code} — {v.company_name}</option>)}
                  </select>
                </div>
              </div>
              <div className={styles.field} style={{ marginTop: 12 }}>
                <label className={styles.fieldLabel}>Technical Specification / Grade / Notes</label>
                <textarea className={styles.textarea} value={modal.specification} onChange={(e) => setModal((p) => ({ ...p, specification: e.target.value }))} />
              </div>
            </div>
            <div className={styles.modalFooter}>
              <button type="button" className={styles.btn} onClick={() => setModal(null)}>Cancel</button>
              <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`} disabled={saving}>{saving ? 'Saving...' : 'Save Item'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Stock Adjustment Modal */}
      {stockModal && (
        <div className={styles.modalBackdrop} onClick={() => setStockModal(null)}>
          <form className={styles.modalCard} style={{ width: 'min(480px, 96vw)' }} onClick={(e) => e.stopPropagation()} onSubmit={handleStockSave}>
            <div className={styles.modalHeader}>
              <h3 className={styles.panelTitle}>Adjust Stock — {stockModal.itemLabel}</h3>
              <button type="button" className={styles.btn} onClick={() => setStockModal(null)}><X size={14} /></button>
            </div>
            <div className={styles.modalBody} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className={styles.field}>
                <label className={styles.fieldLabel}>Adjustment Type</label>
                <select className={styles.select} value={stockModal.txnType} onChange={(e) => setStockModal((p) => ({ ...p, txnType: e.target.value }))}>
                  <option value="ADJUSTMENT_IN">Stock In (+)</option>
                  <option value="ADJUSTMENT_OUT">Stock Out / Consumption (-)</option>
                  <option value="RETURN_TO_VENDOR">Return to Vendor (-)</option>
                </select>
              </div>
              <div className={styles.field}>
                <label className={styles.fieldLabel}>Quantity *</label>
                <input className={styles.input} type="number" step="0.001" min="0.001" required value={stockModal.qty} onChange={(e) => setStockModal((p) => ({ ...p, qty: e.target.value }))} />
              </div>
              <div className={styles.field}>
                <label className={styles.fieldLabel}>Remarks</label>
                <input className={styles.input} value={stockModal.remarks} onChange={(e) => setStockModal((p) => ({ ...p, remarks: e.target.value }))} />
              </div>
            </div>
            <div className={styles.modalFooter}>
              <button type="button" className={styles.btn} onClick={() => setStockModal(null)}>Cancel</button>
              <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`} disabled={saving}>{saving ? 'Updating...' : 'Update Stock'}</button>
            </div>
          </form>
        </div>
      )}
      {showImport && (
        <BulkImportModal
          entity="materials"
          tenantId={tenantId}
          notify={notify}
          onClose={() => setShowImport(false)}
          onDone={async () => { setShowImport(false); await reload(); }}
        />
      )}
    </div>
  );
}
