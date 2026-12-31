'use client';

import React, { useMemo, useState } from 'react';
import { CornerDownLeft, Loader2, Save, X } from 'lucide-react';
import styles from '../VisitorGatePass.module.css';
import { recordRgpReturn } from '@/app/actions/visitorGatePass';
import { formatISTDateTime, ITEM_CONDITIONS } from '@/lib/visitorGatePass';

export default function RgpReturnModal({ pass, tenantId = null, settings = {}, onClose, onSaved }) {
  const gateOptions = useMemo(() => {
    const list = (settings?.gates_json || []).filter((g) => ['ALL', 'MATERIAL'].includes(String(g?.type || 'ALL').toUpperCase()));
    return list.length > 0 ? list : [{ name: 'Material Gate' }];
  }, [settings]);

  const [gateName, setGateName] = useState(pass?.gate_name || gateOptions[0]?.name || 'Material Gate');
  const [vehicleNo, setVehicleNo] = useState(pass?.vehicle_no || '');
  const [returnChallanNo, setReturnChallanNo] = useState('');
  const [remarks, setRemarks] = useState('');
  const [entries, setEntries] = useState(() =>
    (pass?.items || []).map((it) => {
      const pending = Math.max(0, Number((Number(it.qty_out) - Number(it.qty_returned)).toFixed(3)));
      return {
        item_id: it.id,
        item_name: it.item_name,
        unit: it.unit,
        qty_out: it.qty_out,
        qty_already: it.qty_returned,
        pending,
        qty_returning: pending,
        condition: 'GOOD',
      };
    })
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const updateEntry = (idx, key, val) => {
    setEntries((prev) => prev.map((r, i) => (i === idx ? { ...r, [key]: val } : r)));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const toReturn = entries.filter((x) => Number(x.qty_returning) > 0);
    if (toReturn.length === 0) return setError('Enter at least one item return quantity > 0.');
    for (const x of toReturn) {
      if (Number(x.qty_returning) > x.pending + 0.0001) {
        return setError(`"${x.item_name}": return qty exceeds pending qty (${x.pending}).`);
      }
    }
    setSaving(true);
    setError('');
    try {
      const res = await recordRgpReturn({
        requestedTenantId: tenantId,
        materialPassId: pass.id,
        gateName,
        vehicleNo,
        returnChallanNo,
        remarks,
        returns: toReturn.map((x) => ({
          item_id: x.item_id,
          qty_returning: Number(x.qty_returning),
          condition: x.condition,
        })),
      });
      if (!res?.success) {
        setError(res?.error || 'Could not record return.');
        return;
      }
      onSaved?.(res.pass, res.receipt);
    } catch (err) {
      setError(err?.message || 'Unexpected error.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.modalOverlay} role="dialog" aria-modal="true">
      <form className={styles.modalPanel} style={{ maxWidth: 820 }} onSubmit={handleSubmit}>
        <div className={styles.modalHeader}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CornerDownLeft size={18} color="#059669" />
            <div>
              <div style={{ fontSize: 15, fontWeight: 800 }}>Record RGP Return — {pass.pass_code}</div>
              <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>{pass.party_name} · Supports partial or full material return.</div>
            </div>
          </div>
          <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'inherit' }}>
            <X size={20} />
          </button>
        </div>

        <div className={styles.modalBody}>
          {error && (
            <div style={{ marginBottom: 12, padding: '8px 12px', borderRadius: 8, background: '#fff1f2', border: '1px solid #fecdd3', color: '#be123c', fontSize: 12.5, fontWeight: 600 }}>
              {error}
            </div>
          )}

          <div data-vgp-grid="two" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10, marginBottom: 14 }}>
            <div>
              <label className={styles.fieldLabel}>Receiving Gate</label>
              <select className={styles.select} value={gateName} onChange={(e) => setGateName(e.target.value)}>
                {gateOptions.map((g) => <option key={g.name} value={g.name}>{g.name}</option>)}
              </select>
            </div>
            <div>
              <label className={styles.fieldLabel}>Vehicle Number</label>
              <input className={styles.input} value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value.toUpperCase())} />
            </div>
            <div>
              <label className={styles.fieldLabel}>Return Challan / Bill No.</label>
              <input className={styles.input} value={returnChallanNo} onChange={(e) => setReturnChallanNo(e.target.value)} placeholder="Vendor return challan" />
            </div>
          </div>

          <div style={{ overflowX: 'auto', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 10 }}>
            <table style={{ width: '100%', minWidth: 640, borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead>
                <tr>
                  <th style={{ padding: '7px 10px', textAlign: 'left' }}>Item</th>
                  <th style={{ padding: '7px 10px', textAlign: 'right' }}>Out</th>
                  <th style={{ padding: '7px 10px', textAlign: 'right' }}>Returned</th>
                  <th style={{ padding: '7px 10px', textAlign: 'right' }}>Pending</th>
                  <th style={{ padding: '7px 10px', textAlign: 'right', width: 120 }}>Receiving Now</th>
                  <th style={{ padding: '7px 10px', textAlign: 'left', width: 140 }}>Condition</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((row, idx) => (
                  <tr key={row.item_id} style={{ borderTop: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                    <td style={{ padding: '7px 10px', fontWeight: 600 }}>
                      {row.item_name} <span style={{ color: 'var(--spc-view-muted, #64748b)', fontWeight: 400 }}>({row.unit})</span>
                    </td>
                    <td style={{ padding: '7px 10px', textAlign: 'right' }}>{row.qty_out}</td>
                    <td style={{ padding: '7px 10px', textAlign: 'right' }}>{row.qty_already}</td>
                    <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 700, color: row.pending > 0 ? '#c2410c' : '#059669' }}>{row.pending}</td>
                    <td style={{ padding: '6px 10px' }}>
                      <input
                        className={styles.input}
                        type="number"
                        min={0}
                        max={row.pending}
                        step="any"
                        disabled={row.pending <= 0}
                        style={{ textAlign: 'right' }}
                        value={row.qty_returning}
                        onChange={(e) => updateEntry(idx, 'qty_returning', e.target.value)}
                      />
                    </td>
                    <td style={{ padding: '6px 10px' }}>
                      <select className={styles.select} disabled={row.pending <= 0} value={row.condition} onChange={(e) => updateEntry(idx, 'condition', e.target.value)}>
                        {ITEM_CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ marginTop: 12 }}>
            <label className={styles.fieldLabel}>Receiving Remarks</label>
            <textarea className={styles.textarea} rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Condition / shortage / security remarks..." />
          </div>

          {Array.isArray(pass?.returns) && pass.returns.length > 0 && (
            <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px dashed var(--spc-view-border, #cbd5e1)' }}>
              <div style={{ fontSize: 12.5, fontWeight: 800, marginBottom: 6 }}>Previous Return Receipts ({pass.returns.length})</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {pass.returns.map((rt) => (
                  <div key={rt.id} className={styles.rowBox} style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                    <div style={{ fontSize: 12, fontWeight: 700 }}>
                      {rt.return_receipt_no} · Qty {rt.total_qty_returned}
                      <span style={{ fontWeight: 500, color: 'var(--spc-view-muted, #64748b)' }}> ({formatISTDateTime(rt.received_at)})</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>
                      {rt.gate_name}{rt.return_challan_no ? ` · Challan: ${rt.return_challan_no}` : ''}{rt.received_by_name ? ` · by ${rt.received_by_name}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className={styles.modalFooter}>
          <button type="button" onClick={onClose} style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'transparent', color: 'inherit', fontWeight: 600, cursor: 'pointer' }}>
            Cancel
          </button>
          <button type="submit" disabled={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 16px', borderRadius: 8, border: 'none', background: '#059669', color: '#fff', fontWeight: 700, cursor: 'pointer', opacity: saving ? 0.7 : 1 }}>
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            Confirm Material Return
          </button>
        </div>
      </form>
    </div>
  );
}
