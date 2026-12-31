'use client';

import React, { useMemo, useState } from 'react';
import { Plus, Pencil, KeyRound, ShieldCheck, Upload, X } from 'lucide-react';
import { saveVendor, configureVendorPortalAccess, clearVendorBankChangeFlag } from '@/app/actions/vendorManagement';
import { reviewBankChangeRequest } from '@/app/actions/vendorPhase234';
import { VENDOR_STAGES } from '@/lib/vendorManagement';
import BulkImportModal from '../modals/BulkImportModal';
import styles from '../VendorManagement.module.css';

const EMPTY_VENDOR = {
  id: '',
  company_name: '',
  trade_name: '',
  vendor_type: 'BOTH',
  category: 'General',
  tier: 'REGULAR',
  onboarding_stage: 'S00',
  status_reason: '',
  gstin: '',
  pan: '',
  is_msme: false,
  msme_udyam_no: '',
  msme_category: '',
  primary_contact_name: '',
  phone: '',
  email: '',
  city: '',
  state: 'Punjab',
  pincode: '',
  address: '',
  credit_days: 30,
  payment_terms: 'Net 30',
  bank_name: '',
  bank_account_holder: '',
  bank_account_no: '',
  bank_ifsc: '',
  bank_branch: '',
  notes: '',
};

export default function VendorsMasterTab({ ws, p234, tenantId, reload, notify }) {
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState('ALL');
  const [modal, setModal] = useState(null);
  const [portalModal, setPortalModal] = useState(null);
  const [showImport, setShowImport] = useState(false);
  const [generatedPinInfo, setGeneratedPinInfo] = useState(null);
  const [saving, setSaving] = useState(false);
  const pendingBankReqs = useMemo(() => (p234?.bankChangeRequests || []).filter((r) => r.status === 'PENDING'), [p234]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (ws.vendors || []).filter((v) => {
      if (stageFilter !== 'ALL' && v.onboarding_stage !== stageFilter) return false;
      if (!q) return true;
      return `${v.vendor_code} ${v.company_name} ${v.gstin} ${v.phone} ${v.email} ${v.category}`.toLowerCase().includes(q);
    });
  }, [ws.vendors, search, stageFilter]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    const res = await saveVendor(modal, tenantId);
    setSaving(false);
    if (!res?.success) return notify(res?.error || 'Failed to save vendor', 'error');
    notify(`Saved vendor ${res.data.vendor_code}${res.bankChanged ? ' (Bank change flagged for manager review!)' : ''}`, res.bankChanged ? 'warn' : 'ok');
    setModal(null);
    await reload();
  };

  const handlePortalSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    const res = await configureVendorPortalAccess(portalModal, tenantId);
    setSaving(false);
    if (!res?.success) return notify(res?.error || 'Portal update failed', 'error');
    if (res.generatedSecret) {
      setGeneratedPinInfo({ username: res.data.portal_username, secret: res.generatedSecret, company: res.data.company_name });
    }
    notify(`Vendor portal ${res.data.portal_enabled ? 'updated' : 'disabled'} for ${res.data.vendor_code}`);
    if (!res.generatedSecret) setPortalModal(null);
    await reload();
  };

  const handleVerifyBank = async (vendorId) => {
    const res = await clearVendorBankChangeFlag(vendorId, tenantId);
    if (!res?.success) return notify(res?.error || 'Cannot verify bank change', 'error');
    notify('Bank account change verified and cleared.');
    await reload();
  };

  const handleBankReq = async (requestId, decision) => {
    const remarks = decision === 'REJECTED' ? (window.prompt('Rejection reason:') || '') : '';
    const res = await reviewBankChangeRequest({ requestId, decision, remarks }, tenantId);
    if (!res?.success) return notify(res?.error || 'Review failed', 'error');
    notify(`Bank change request ${decision}!`);
    await reload();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {pendingBankReqs.length > 0 && (
        <div className={styles.panel}>
          <div className={styles.panelHeader}><h3 className={styles.panelTitle}>Pending Bank Account Changes (Maker–Checker: {pendingBankReqs.length})</h3></div>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th>Vendor</th><th>Old A/C</th><th>Requested New A/C</th><th>Requested By</th><th>Action</th></tr></thead>
              <tbody>
                {pendingBankReqs.map((r) => {
                  const v = (ws.vendors || []).find((x) => x.id === r.vendor_id);
                  return (
                    <tr key={r.id}>
                      <td><strong>{v?.company_name || r.vendor_id}</strong></td>
                      <td style={{ fontFamily: 'monospace', fontSize: 11.5 }}>{r.old_bank_json?.bank_account_no || '-'} ({r.old_bank_json?.bank_ifsc || '-'})</td>
                      <td style={{ fontFamily: 'monospace', fontSize: 11.5, color: '#b45309', fontWeight: 700 }}>{r.new_bank_json?.bank_account_no || '-'} ({r.new_bank_json?.bank_ifsc || '-'})</td>
                      <td>{r.requested_by_name}</td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button type="button" className={`${styles.btn} ${styles.btnSuccess} ${styles.btnSm}`} onClick={() => handleBankReq(r.id, 'APPROVED')}>Approve</button>
                          <button type="button" className={`${styles.btn} ${styles.btnDanger} ${styles.btnSm}`} onClick={() => handleBankReq(r.id, 'REJECTED')}>Reject</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <div className={styles.panel}>
        <div className={styles.panelHeader}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <h3 className={styles.panelTitle}>Vendors & KYC Pipeline ({filtered.length})</h3>
            <input className={`${styles.input} ${styles.inputSm}`} placeholder="Search name, code, GSTIN..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className={`${styles.select} ${styles.inputSm}`} value={stageFilter} onChange={(e) => setStageFilter(e.target.value)}>
              <option value="ALL">All Stages</option>
              {VENDOR_STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className={styles.btn} onClick={() => setShowImport(true)}>
              <Upload size={14} /> Bulk Import (.xlsx)
            </button>
            <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setModal({ ...EMPTY_VENDOR })}>
              <Plus size={14} /> Add Vendor
            </button>
          </div>
        </div>

        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Code</th>
                <th>Vendor / Contact</th>
                <th>Type / Tier</th>
                <th>GSTIN / MSME</th>
                <th>Stage</th>
                <th>Portal Login</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={7} className={styles.emptyState}>No vendors added yet. Click “Add Vendor” to start onboarding.</td></tr>
              ) : filtered.map((v) => {
                const st = VENDOR_STAGES.find((s) => s.id === v.onboarding_stage) || VENDOR_STAGES[0];
                return (
                  <tr key={v.id}>
                    <td><strong>{v.vendor_code}</strong></td>
                    <td>
                      <div style={{ fontWeight: 700 }}>{v.company_name}</div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>
                        {[v.primary_contact_name, v.phone, v.email].filter(Boolean).join(' · ') || '-'}
                      </div>
                      {v.bank_change_pending && (
                        <div style={{ marginTop: 4, display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                          <span className={styles.badge} style={{ background: '#fee2e2', color: '#991b1b' }}>⚠️ Bank Changed</span>
                          <button type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={() => handleVerifyBank(v.id)}>
                            <ShieldCheck size={12} /> Verify
                          </button>
                        </div>
                      )}
                    </td>
                    <td>
                      <div>{v.vendor_type}</div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>{v.tier} · {v.payment_terms}</div>
                    </td>
                    <td>
                      <div style={{ fontFamily: 'monospace', fontSize: 11.5 }}>{v.gstin || '-'}</div>
                      {v.is_msme && <span className={styles.badge} style={{ background: '#dcfce7', color: '#166534', marginTop: 3 }}>MSME (45d)</span>}
                    </td>
                    <td><span className={styles.badge} style={{ color: st.color, background: st.bg }}>{st.label}</span></td>
                    <td>
                      {v.portal_enabled ? (
                        <div>
                          <span className={styles.badge} style={{ background: '#dbeafe', color: '#1d4ed8' }}>Active ({v.portal_secret_type})</span>
                          <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>{v.portal_username}</div>
                        </div>
                      ) : (
                        <span style={{ color: '#94a3b8', fontSize: 12 }}>Disabled</span>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={() => setModal({ ...v })}>
                          <Pencil size={12} /> Edit
                        </button>
                        <button type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={() => {
                          setGeneratedPinInfo(null);
                          setPortalModal({
                            vendorId: v.id,
                            companyName: v.company_name,
                            portalEnabled: v.portal_enabled !== false,
                            portalUsername: v.portal_username || v.vendor_code.toLowerCase(),
                            secretType: v.portal_secret_type || 'PIN',
                            secret: '',
                            autoGenerate: false,
                            revokeSessions: false,
                            unlock: Boolean(v.portal_locked_until),
                            sendCredentials: true,
                          });
                        }}>
                          <KeyRound size={12} /> Portal
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Vendor Modal */}
      {modal && (
        <div className={styles.modalBackdrop} onClick={() => setModal(null)}>
          <form className={styles.modalCard} onClick={(e) => e.stopPropagation()} onSubmit={handleSave}>
            <div className={styles.modalHeader}>
              <h3 className={styles.panelTitle}>{modal.id ? `Edit Vendor — ${modal.vendor_code}` : 'Onboard New Vendor'}</h3>
              <button type="button" className={styles.btn} onClick={() => setModal(null)}><X size={14} /></button>
            </div>
            <div className={styles.modalBody}>
              <div className={styles.formGrid}>
                <div className={styles.field}><label className={styles.fieldLabel}>Company Name *</label><input className={styles.input} required value={modal.company_name} onChange={(e) => setModal((p) => ({ ...p, company_name: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Vendor Type</label><select className={styles.select} value={modal.vendor_type} onChange={(e) => setModal((p) => ({ ...p, vendor_type: e.target.value }))}><option value="BOTH">Both (Goods & Services)</option><option value="GOODS">Goods / Material</option><option value="SERVICE">Services / AMC / SaaS</option></select></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Onboarding Stage</label><select className={styles.select} value={modal.onboarding_stage} onChange={(e) => setModal((p) => ({ ...p, onboarding_stage: e.target.value }))}>{VENDOR_STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Risk Tier</label><select className={styles.select} value={modal.tier} onChange={(e) => setModal((p) => ({ ...p, tier: e.target.value }))}><option value="CRITICAL">Critical / Strategic</option><option value="REGULAR">Regular</option><option value="ONE_TIME">One-Time</option></select></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Category</label><input className={styles.input} value={modal.category} onChange={(e) => setModal((p) => ({ ...p, category: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>GSTIN</label><input className={styles.input} maxLength={15} value={modal.gstin} onChange={(e) => setModal((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>PAN</label><input className={styles.input} maxLength={10} value={modal.pan} onChange={(e) => setModal((p) => ({ ...p, pan: e.target.value.toUpperCase() }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Contact Person</label><input className={styles.input} value={modal.primary_contact_name} onChange={(e) => setModal((p) => ({ ...p, primary_contact_name: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>WhatsApp / Phone</label><input className={styles.input} value={modal.phone} onChange={(e) => setModal((p) => ({ ...p, phone: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Email</label><input className={styles.input} type="email" value={modal.email} onChange={(e) => setModal((p) => ({ ...p, email: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>State</label><input className={styles.input} value={modal.state} onChange={(e) => setModal((p) => ({ ...p, state: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>City</label><input className={styles.input} value={modal.city} onChange={(e) => setModal((p) => ({ ...p, city: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Credit Days</label><input className={styles.input} type="number" min="0" value={modal.credit_days} onChange={(e) => setModal((p) => ({ ...p, credit_days: Number(e.target.value), payment_terms: `Net ${e.target.value}` }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Bank Name</label><input className={styles.input} value={modal.bank_name} onChange={(e) => setModal((p) => ({ ...p, bank_name: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Account Number</label><input className={styles.input} value={modal.bank_account_no} onChange={(e) => setModal((p) => ({ ...p, bank_account_no: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>IFSC Code</label><input className={styles.input} value={modal.bank_ifsc} onChange={(e) => setModal((p) => ({ ...p, bank_ifsc: e.target.value.toUpperCase() }))} /></div>
                <div className={styles.field} style={{ justifyContent: 'center' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600 }}>
                    <input type="checkbox" checked={Boolean(modal.is_msme)} onChange={(e) => setModal((p) => ({ ...p, is_msme: e.target.checked }))} />
                    MSME / Udyam Registered (45d Rule)
                  </label>
                </div>
                {modal.is_msme && (
                  <div className={styles.field}><label className={styles.fieldLabel}>Udyam No.</label><input className={styles.input} value={modal.msme_udyam_no} onChange={(e) => setModal((p) => ({ ...p, msme_udyam_no: e.target.value }))} /></div>
                )}
              </div>
              {['ON_HOLD', 'BLACKLISTED'].includes(modal.onboarding_stage) && (
                <div className={styles.field} style={{ marginTop: 12 }}>
                  <label className={styles.fieldLabel}>Hold / Blacklist Reason *</label>
                  <input className={styles.input} required value={modal.status_reason} onChange={(e) => setModal((p) => ({ ...p, status_reason: e.target.value }))} />
                </div>
              )}
              <div className={styles.field} style={{ marginTop: 12 }}>
                <label className={styles.fieldLabel}>Full Address</label>
                <textarea className={styles.textarea} value={modal.address} onChange={(e) => setModal((p) => ({ ...p, address: e.target.value }))} />
              </div>
            </div>
            <div className={styles.modalFooter}>
              <button type="button" className={styles.btn} onClick={() => setModal(null)}>Cancel</button>
              <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`} disabled={saving}>{saving ? 'Saving...' : 'Save Vendor'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Vendor Portal Credentials Modal */}
      {portalModal && (
        <div className={styles.modalBackdrop} onClick={() => setPortalModal(null)}>
          <form className={styles.modalCard} style={{ width: 'min(520px, 96vw)' }} onClick={(e) => e.stopPropagation()} onSubmit={handlePortalSave}>
            <div className={styles.modalHeader}>
              <h3 className={styles.panelTitle}>Vendor Portal Login — {portalModal.companyName}</h3>
              <button type="button" className={styles.btn} onClick={() => setPortalModal(null)}><X size={14} /></button>
            </div>
            <div className={styles.modalBody} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {generatedPinInfo && (
                <div className={`${styles.banner} ${styles.bannerOk}`} style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
                  <strong>New Vendor Portal Credentials Generated! (Shown once — copy/share securely)</strong>
                  <div>URL: <code>/vendor-portal</code> · Username: <code>{generatedPinInfo.username}</code> · PIN: <code>{generatedPinInfo.secret}</code></div>
                </div>
              )}
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700 }}>
                <input type="checkbox" checked={portalModal.portalEnabled} onChange={(e) => setPortalModal((p) => ({ ...p, portalEnabled: e.target.checked }))} />
                Enable Full Vendor Portal Login (`/vendor-portal`)
              </label>
              <div className={styles.field}>
                <label className={styles.fieldLabel}>Portal Username</label>
                <input className={styles.input} value={portalModal.portalUsername} onChange={(e) => setPortalModal((p) => ({ ...p, portalUsername: e.target.value }))} />
              </div>
              <div className={styles.field}>
                <label className={styles.fieldLabel}>Secret Type</label>
                <select className={styles.select} value={portalModal.secretType} onChange={(e) => setPortalModal((p) => ({ ...p, secretType: e.target.value }))}>
                  <option value="PIN">Numeric PIN (4–6 digits)</option>
                  <option value="PASSWORD">Password (6+ characters)</option>
                </select>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                <input type="checkbox" checked={portalModal.autoGenerate} onChange={(e) => setPortalModal((p) => ({ ...p, autoGenerate: e.target.checked }))} />
                Auto-generate random 6-digit PIN
              </label>
              {!portalModal.autoGenerate && (
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Set New {portalModal.secretType} (leave blank to keep existing)</label>
                  <input className={styles.input} type="password" value={portalModal.secret} onChange={(e) => setPortalModal((p) => ({ ...p, secret: e.target.value }))} placeholder={portalModal.secretType === 'PIN' ? 'e.g. 482910' : 'Min 6 characters'} />
                </div>
              )}
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                <input type="checkbox" checked={portalModal.sendCredentials} onChange={(e) => setPortalModal((p) => ({ ...p, sendCredentials: e.target.checked }))} />
                Send login credentials via Email + WhatsApp automatically
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                <input type="checkbox" checked={portalModal.revokeSessions} onChange={(e) => setPortalModal((p) => ({ ...p, revokeSessions: e.target.checked }))} />
                Force logout active vendor sessions
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                <input type="checkbox" checked={portalModal.unlock} onChange={(e) => setPortalModal((p) => ({ ...p, unlock: e.target.checked }))} />
                Clear brute-force lockout if locked
              </label>
            </div>
            <div className={styles.modalFooter}>
              <button type="button" className={styles.btn} onClick={() => setPortalModal(null)}>Close</button>
              <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`} disabled={saving}>{saving ? 'Saving...' : 'Save Portal Access'}</button>
            </div>
          </form>
        </div>
      )}
      {showImport && (
        <BulkImportModal
          entity="vendors"
          tenantId={tenantId}
          notify={notify}
          onClose={() => setShowImport(false)}
          onDone={async () => { setShowImport(false); await reload(); }}
        />
      )}
    </div>
  );
}
