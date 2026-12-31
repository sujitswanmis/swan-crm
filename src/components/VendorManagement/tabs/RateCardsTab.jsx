'use client';

import React, { useMemo, useState } from 'react';
import { Plus, Pencil, Upload, X } from 'lucide-react';
import { saveVendorRateCard } from '@/app/actions/vendorManagement';
import { GST_RATE_OPTIONS, formatCurrencyINR } from '@/lib/vendorManagement';
import BulkImportModal from '../modals/BulkImportModal';
import styles from '../VendorManagement.module.css';

const EMPTY_RC = {
  vendor_id: '',
  material_id: '',
  unit_rate: '',
  gst_rate: 18,
  moq: 1,
  lead_time_days: 7,
  credit_days: 30,
  valid_from: '',
  valid_to: '',
  is_preferred: false,
  is_backup: false,
  remarks: '',
};

export default function RateCardsTab({ ws, tenantId, reload, notify }) {
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState(null);
  const [showImport, setShowImport] = useState(false);
  const [saving, setSaving] = useState(false);

  const vendorMap = useMemo(() => Object.fromEntries((ws.vendors || []).map((v) => [v.id, v])), [ws.vendors]);
  const matMap = useMemo(() => Object.fromEntries((ws.materials || []).map((m) => [m.id, m])), [ws.materials]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (ws.rateCards || []).filter((r) => {
      if (!q) return true;
      const v = vendorMap[r.vendor_id];
      const m = matMap[r.material_id];
      return `${v?.company_name || ''} ${v?.vendor_code || ''} ${m?.name || ''} ${m?.item_code || ''}`.toLowerCase().includes(q);
    });
  }, [ws.rateCards, search, vendorMap, matMap]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    const res = await saveVendorRateCard(modal, tenantId);
    setSaving(false);
    if (!res?.success) return notify(res?.error || 'Failed to save rate card', 'error');
    notify('Rate card saved!');
    setModal(null);
    await reload();
  };

  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className={styles.panel}>
      <div className={styles.panelHeader}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <h3 className={styles.panelTitle}>Vendor Rate Cards & Contracts ({filtered.length})</h3>
          <input className={`${styles.input} ${styles.inputSm}`} placeholder="Search vendor or material..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className={styles.btn} onClick={() => setShowImport(true)}>
            <Upload size={14} /> Bulk Import (.xlsx)
          </button>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setModal({ ...EMPTY_RC })}>
            <Plus size={14} /> Add / Update Rate
          </button>
        </div>
      </div>

      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Material / Service</th>
              <th>Vendor</th>
              <th>Fixed Rate</th>
              <th>MOQ / Lead</th>
              <th>Credit</th>
              <th>Validity</th>
              <th>Priority</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr><td colSpan={8} className={styles.emptyState}>No rate cards mapped yet. Map vendor rates for auto-fill inside POs!</td></tr>
            ) : filtered.map((r) => {
              const v = vendorMap[r.vendor_id];
              const m = matMap[r.material_id];
              const expired = r.valid_to && r.valid_to < today;
              return (
                <tr key={r.id}>
                  <td><strong>{m?.item_code || '-'}</strong><div>{m?.name || 'Deleted'}</div></td>
                  <td><strong>{v?.company_name || '-'}</strong><div style={{ fontSize: 11, color: '#64748b' }}>{v?.vendor_code}</div></td>
                  <td><strong>{formatCurrencyINR(r.unit_rate)}</strong><div style={{ fontSize: 11, color: '#64748b' }}>+ {r.gst_rate}% GST / {m?.uom || 'Unit'}</div></td>
                  <td>{r.moq} · {r.lead_time_days}d</td>
                  <td>Net {r.credit_days}d</td>
                  <td>
                    {r.valid_to ? (
                      <span className={styles.badge} style={{ background: expired ? '#fee2e2' : '#f1f5f9', color: expired ? '#991b1b' : '#334155' }}>
                        {expired ? 'Expired: ' : 'Till '}{r.valid_to}
                      </span>
                    ) : 'Open'}
                  </td>
                  <td>
                    {r.is_preferred && <span className={styles.badge} style={{ background: '#dcfce7', color: '#166534' }}>Preferred</span>}
                    {r.is_backup && <span className={styles.badge} style={{ background: '#dbeafe', color: '#1d4ed8', marginLeft: 4 }}>Backup</span>}
                  </td>
                  <td>
                    <button type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={() => setModal({ ...r, valid_from: r.valid_from || '', valid_to: r.valid_to || '' })}>
                      <Pencil size={12} /> Edit
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {modal && (
        <div className={styles.modalBackdrop} onClick={() => setModal(null)}>
          <form className={styles.modalCard} style={{ width: 'min(620px, 96vw)' }} onClick={(e) => e.stopPropagation()} onSubmit={handleSave}>
            <div className={styles.modalHeader}>
              <h3 className={styles.panelTitle}>Add / Update Vendor Rate Card</h3>
              <button type="button" className={styles.btn} onClick={() => setModal(null)}><X size={14} /></button>
            </div>
            <div className={styles.modalBody}>
              <div className={styles.formGrid}>
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Material / Service *</label>
                  <select className={styles.select} required value={modal.material_id} onChange={(e) => {
                    const mat = matMap[e.target.value];
                    setModal((p) => ({ ...p, material_id: e.target.value, gst_rate: mat?.gst_rate ?? p.gst_rate, unit_rate: p.unit_rate || mat?.standard_rate || '' }));
                  }}>
                    <option value="">-- Select Material --</option>
                    {(ws.materials || []).map((m) => <option key={m.id} value={m.id}>{m.item_code} — {m.name} ({m.uom})</option>)}
                  </select>
                </div>
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Vendor *</label>
                  <select className={styles.select} required value={modal.vendor_id} onChange={(e) => setModal((p) => ({ ...p, vendor_id: e.target.value }))}>
                    <option value="">-- Select Vendor --</option>
                    {(ws.vendors || []).map((v) => <option key={v.id} value={v.id}>{v.vendor_code} — {v.company_name}</option>)}
                  </select>
                </div>
                <div className={styles.field}><label className={styles.fieldLabel}>Unit Rate (₹) *</label><input className={styles.input} type="number" step="0.01" min="0.01" required value={modal.unit_rate} onChange={(e) => setModal((p) => ({ ...p, unit_rate: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>GST %</label><select className={styles.select} value={modal.gst_rate} onChange={(e) => setModal((p) => ({ ...p, gst_rate: Number(e.target.value) }))}>{GST_RATE_OPTIONS.map((g) => <option key={g} value={g}>{g}%</option>)}</select></div>
                <div className={styles.field}><label className={styles.fieldLabel}>MOQ</label><input className={styles.input} type="number" step="0.001" min="0.001" value={modal.moq} onChange={(e) => setModal((p) => ({ ...p, moq: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Lead Time (Days)</label><input className={styles.input} type="number" min="0" value={modal.lead_time_days} onChange={(e) => setModal((p) => ({ ...p, lead_time_days: Number(e.target.value) }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Credit Days</label><input className={styles.input} type="number" min="0" value={modal.credit_days} onChange={(e) => setModal((p) => ({ ...p, credit_days: Number(e.target.value) }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Valid From</label><input className={styles.input} type="date" value={modal.valid_from} onChange={(e) => setModal((p) => ({ ...p, valid_from: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Valid Till</label><input className={styles.input} type="date" value={modal.valid_to} onChange={(e) => setModal((p) => ({ ...p, valid_to: e.target.value }))} /></div>
              </div>
              <div style={{ display: 'flex', gap: 18, marginTop: 12, flexWrap: 'wrap' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600 }}>
                  <input type="checkbox" checked={Boolean(modal.is_preferred)} onChange={(e) => setModal((p) => ({ ...p, is_preferred: e.target.checked, is_backup: e.target.checked ? false : p.is_backup }))} />
                  Preferred Vendor
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600 }}>
                  <input type="checkbox" checked={Boolean(modal.is_backup)} onChange={(e) => setModal((p) => ({ ...p, is_backup: e.target.checked, is_preferred: e.target.checked ? false : p.is_preferred }))} />
                  Backup Vendor
                </label>
              </div>
            </div>
            <div className={styles.modalFooter}>
              <button type="button" className={styles.btn} onClick={() => setModal(null)}>Cancel</button>
              <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`} disabled={saving}>{saving ? 'Saving...' : 'Save Rate'}</button>
            </div>
          </form>
        </div>
      )}
      {showImport && (
        <BulkImportModal
          entity="rate_cards"
          tenantId={tenantId}
          notify={notify}
          onClose={() => setShowImport(false)}
          onDone={async () => { setShowImport(false); await reload(); }}
        />
      )}
    </div>
  );
}
